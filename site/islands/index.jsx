// Interactive pieces inside posts. A post's markdown holds <div data-island="name" data-props='{…}'></div>;
// these mount there after each page load and unmount before the page is swapped out.

import { render } from 'preact';
import { WaterSim } from './water-sim.jsx';
import { InteractiveFunction } from './interactive-function.jsx';

const islands = { 'water-sim': WaterSim, 'interactive-function': InteractiveFunction };

export function mountIslands(root) {
  for (const el of root.querySelectorAll('[data-island]')) {
    const Component = islands[el.dataset.island];
    if (!Component || el.dataset.mounted) continue;
    el.dataset.mounted = '1';
    render(<Component {...JSON.parse(el.dataset.props || '{}')} />, el);
  }
}

export function unmountIslands(root) {
  for (const el of root.querySelectorAll('[data-island][data-mounted]')) render(null, el);
}
