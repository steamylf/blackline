// Small, safe expression language for admin-defined columns, panels and alerts.
// No eval: input is tokenised, parsed by recursive descent and compiled to closures.
window.BL = window.BL || {};

(function () {
  const FUNCS = {
    min: Math.min, max: Math.max, abs: Math.abs, floor: Math.floor, ceil: Math.ceil,
    round: (v, d) => { const f = Math.pow(10, d || 0); return Math.round(v * f) / f; },
    if: (c, a, b) => (c ? a : b),
  };

  function tokenize(src) {
    const toks = []; let i = 0;
    while (i < src.length) {
      const c = src[i];
      if (/\s/.test(c)) { i++; continue; }
      if (/[0-9.]/.test(c)) {
        let j = i; while (j < src.length && /[0-9.]/.test(src[j])) j++;
        const n = Number(src.slice(i, j)); if (Number.isNaN(n)) throw new Error('Bad number at ' + i);
        toks.push({ t: 'num', v: n }); i = j; continue;
      }
      if (/[A-Za-z_]/.test(c)) {
        let j = i; while (j < src.length && /[A-Za-z0-9_]/.test(src[j])) j++;
        toks.push({ t: 'id', v: src.slice(i, j) }); i = j; continue;
      }
      const two = src.slice(i, i + 2);
      if (['<=', '>=', '==', '!=', '&&', '||'].includes(two)) { toks.push({ t: 'op', v: two }); i += 2; continue; }
      if ('+-*/%^()<>,!'.includes(c)) { toks.push({ t: 'op', v: c }); i++; continue; }
      throw new Error('Unexpected "' + c + '" at position ' + (i + 1));
    }
    return toks;
  }

  function compile(src, allowedVars) {
    if (typeof src !== 'string' || !src.trim()) throw new Error('Formula is empty');
    if (src.length > 500) throw new Error('Formula is too long');
    const toks = tokenize(src); let p = 0;
    const peek = () => toks[p], isOp = (v) => toks[p] && toks[p].t === 'op' && toks[p].v === v;
    const expect = (v) => { if (!isOp(v)) throw new Error('Expected "' + v + '"'); p++; };

    function bin(next, ops, fn) {
      return function () {
        let left = next();
        while (toks[p] && toks[p].t === 'op' && ops.includes(toks[p].v)) {
          const op = toks[p++].v; const right = next(); const l = left;
          left = (ctx) => fn(op, l(ctx), right(ctx));
        }
        return left;
      };
    }
    const arith = (op, a, b) => op === '+' ? a + b : op === '-' ? a - b : op === '*' ? a * b
      : op === '/' ? (b === 0 ? 0 : a / b) : op === '%' ? (b === 0 ? 0 : a % b) : 0;
    const cmp = (op, a, b) => +(op === '<' ? a < b : op === '>' ? a > b : op === '<=' ? a <= b
      : op === '>=' ? a >= b : op === '==' ? a === b : a !== b);

    function primary() {
      const tk = peek(); if (!tk) throw new Error('Formula ends too early');
      if (tk.t === 'num') { p++; const v = tk.v; return () => v; }
      if (tk.t === 'id') {
        p++;
        if (isOp('(')) {
          const fn = FUNCS[tk.v]; if (!fn) throw new Error('Unknown function "' + tk.v + '"');
          p++; const args = [];
          if (!isOp(')')) { do { args.push(orExpr()); } while (isOp(',') && ++p); }
          expect(')');
          return (ctx) => fn.apply(null, args.map((a) => a(ctx)));
        }
        if (allowedVars && !(tk.v in allowedVars)) throw new Error('Unknown stat "' + tk.v + '"');
        const name = tk.v; return (ctx) => Number(ctx[name]) || 0;
      }
      if (isOp('(')) { p++; const e = orExpr(); expect(')'); return e; }
      throw new Error('Unexpected "' + tk.v + '"');
    }
    function power() {
      const base = primary();
      if (isOp('^')) { p++; const ex = unary(); return (ctx) => Math.pow(base(ctx), ex(ctx)); }
      return base;
    }
    function unary() {
      if (isOp('-')) { p++; const e = unary(); return (ctx) => -e(ctx); }
      if (isOp('!')) { p++; const e = unary(); return (ctx) => +!e(ctx); }
      return power();
    }
    const mul = bin(unary, ['*', '/', '%'], arith);
    const add = bin(mul, ['+', '-'], arith);
    const comp = bin(add, ['<', '>', '<=', '>=', '==', '!='], cmp);
    const andE = bin(comp, ['&&'], (op, a, b) => +(a && b));
    const orExpr = bin(andE, ['||'], (op, a, b) => +(a || b));

    const fn = orExpr();
    if (p < toks.length) throw new Error('Unexpected "' + toks[p].v + '"');
    return (ctx) => { const v = fn(ctx); return Number.isFinite(v) ? v : 0; };
  }

  const cache = new Map();
  BL.formula = {
    compile,
    // Compile once and cache; returns null for invalid formulas instead of throwing.
    get(src) {
      if (cache.has(src)) return cache.get(src);
      let fn = null; try { fn = compile(src, BL.FORMULA_VARS); } catch (e) { fn = null; }
      cache.set(src, fn); return fn;
    },
    validate(src) { try { compile(src, BL.FORMULA_VARS); return null; } catch (e) { return e.message; } },
  };
})();
