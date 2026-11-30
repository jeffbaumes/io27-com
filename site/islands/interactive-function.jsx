// Sliders for "You already know backpropagation": move the inputs and watch the output (and each change) move.
// A Preact port of the old site's InteractiveFunction.vue.

import { useState } from 'preact/hooks';

const ops = {
  add: (xs) => xs.reduce((a, b) => a + b, 0),
  multiply: (xs) => xs.reduce((a, b) => a * b, 1),
};

const delta = (now, before) => (now === before ? '' : now > before ? `(+${now - before})` : `(${now - before})`);

export function InteractiveFunction({ inputs, output, func, scale = 20 }) {
  const op = ops[func];
  const [values, setValues] = useState(() => inputs.map((i) => i.value));
  const [last, setLast] = useState(() => ({ values: inputs.map((i) => i.value), out: op(inputs.map((i) => i.value)) }));
  const out = op(values);

  const change = (index, value) => {
    setLast({ values, out });
    setValues(values.map((v, i) => (i === index ? value : v)));
  };

  return (
    <div class="island">
      {inputs.map((input, i) => (
        <div class="fn-row" key={input.name}>
          <input
            type="range" min={input.min ?? 0} max={input.max} value={values[i]}
            style={{ width: `${input.max * scale}px` }}
            aria-label={input.name}
            onInput={(e) => change(i, Number(e.currentTarget.value))}
          />
          <code>{input.name} = {values[i]}</code> <span class="delta">{delta(values[i], last.values[i])}</span>
        </div>
      ))}
      <div class="fn-row out">
        <input type="range" min={output.min ?? 0} max={output.max} value={out} style={{ width: `${output.max * scale}px` }} disabled aria-label={output.name} />
        <code>{output.name} = {out}</code> <span class="delta">{delta(out, last.out)}</span>
      </div>
    </div>
  );
}
