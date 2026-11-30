// Cellular-automata water for "Voxel water simulation": a Preact port of the old site's WaterSimulation.vue,
// which ported a 2009 Processing sketch. The simulation itself is unchanged; the port adds touch and pen
// drawing (pointer events) and scales pointer positions when the canvas is shown smaller than its pixels.

import { useEffect, useRef, useState } from 'preact/hooks';
import playIcon from 'heroicons/24/outline/play.svg';
import pauseIcon from 'heroicons/24/outline/pause.svg';
import resetIcon from 'heroicons/24/outline/arrow-path.svg';
import clearIcon from 'heroicons/24/outline/trash.svg';
import editIcon from 'heroicons/24/outline/paint-brush.svg';

const Icon = ({ svg }) => <span class="btn-icon" dangerouslySetInnerHTML={{ __html: svg.replace('<svg ', '<svg class="icon" width="18" height="18" ') }} />;

const AIR = 0, GROUND = 1, WATER = 2;
const MODE_NAMES = { [GROUND]: 'Ground', [WATER]: 'Water', [AIR]: 'Erase' };
const maxMass = 1.0;
const maxCompress = 0.02;
const minMass = 0.0001;
const minDraw = 0.01;
const maxDraw = 1.1;
const maxSpeed = 1; // max units of water moved out of one block to another, per timestep
const minFlow = 0.01;
const divideFactor = 4;
const blockColors = ['white', 'rgb(200,200,100)']; // air, ground

const constrain = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
const map = (v, a, b, c, d) => c + (d - c) * ((v - a) / (b - a));
const mod = (n, m) => ((n % m) + m) % m;

// Take an amount of water and calculate how it should be split among two vertically adjacent cells.
// Returns the amount of water that should be in the bottom cell.
function stableBottom(total) {
  if (total <= 1) return 1;
  if (total < 2 * maxMass + maxCompress) return (maxMass * maxMass + total * maxCompress) / (maxMass + maxCompress);
  return (total + maxCompress) / 2;
}

// An RGB water color based on the amount of water in the cell.
function waterColor(m) {
  m = constrain(m, minDraw, maxDraw);
  let r = 50, g = 50, b;
  if (m < 1) {
    b = Math.floor(map(m, 0.01, 1, 255, 200));
    r = constrain(Math.floor(map(m, 0.01, 1, 240, 50)), 50, 240);
    g = r;
  } else {
    b = Math.floor(map(m, 1, 1.1, 190, 140));
  }
  return `rgb(${r}, ${g}, ${constrain(b, 140, 255)})`;
}

function createSim({ mapWidth, mapHeight, wrap, initialMap }) {
  const grid = () => Array.from({ length: mapWidth + 2 }, () => new Array(mapHeight + 2).fill(0));
  const blocks = grid(), mass = grid(), newMass = grid();
  const wrapXY = (x, y) => (wrap ? [mod(x, mapWidth), mod(y, mapHeight)] : [x, y]);
  const get = (a, x, y) => { [x, y] = wrapXY(x, y); return a[x][y]; };
  const set = (a, x, y, v) => { [x, y] = wrapXY(x, y); a[x][y] = v; };
  const add = (a, x, y, v) => { [x, y] = wrapXY(x, y); a[x][y] += v; };

  function init() {
    for (let x = 0; x < mapWidth + 2; x++) {
      for (let y = 0; y < mapHeight + 2; y++) {
        let block;
        if (initialMap) {
          const inside = wrap ? x < mapWidth && y < mapHeight : x > 0 && x <= mapWidth && y > 0 && y <= mapHeight;
          block = inside ? (wrap ? initialMap[y][x] : initialMap[y - 1][x - 1]) : AIR;
        } else {
          block = Math.floor(Math.random() * 3);
        }
        set(blocks, x, y, block);
        set(mass, x, y, block === WATER ? maxMass : 0);
        set(newMass, x, y, block === WATER ? maxMass : 0);
      }
    }
    if (!wrap) {
      for (let x = 0; x < mapWidth + 2; x++) { set(blocks, x, 0, AIR); set(blocks, x, mapHeight + 1, AIR); }
      for (let y = 1; y < mapHeight + 1; y++) { set(blocks, 0, y, AIR); set(blocks, mapWidth + 1, y, AIR); }
    }
  }

  function clear() {
    for (let x = 0; x < mapWidth + 2; x++) {
      for (let y = 0; y < mapHeight + 2; y++) { set(blocks, x, y, 0); set(mass, x, y, 0); set(newMass, x, y, 0); }
    }
  }

  function step(smooth) {
    let flow, remaining;
    // Calculate and apply flow for each block
    for (let x = 1; x <= mapWidth; x++) {
      for (let y = 1; y <= mapHeight; y++) {
        if (get(blocks, x, y) === GROUND) continue; // skip inert ground blocks
        // Custom push-only flow
        remaining = get(mass, x, y);
        if (remaining <= 0) continue;

        // The block below this one
        if (mapHeight > 1 && get(blocks, x, y - 1) !== GROUND) {
          flow = stableBottom(remaining + get(mass, x, y - 1)) - get(mass, x, y - 1);
          if (flow > minFlow) flow *= 1 - smooth;
          flow = constrain(flow, 0, Math.min(maxSpeed, remaining));
          add(newMass, x, y, -flow);
          add(newMass, x, y - 1, flow);
          remaining -= flow;
        }
        if (remaining <= 0) continue;

        // Left, then right: equalize the amount of water in this block and its neighbour
        for (const dx of [-1, 1]) {
          if (get(blocks, x + dx, y) !== GROUND) {
            flow = (get(mass, x, y) - get(mass, x + dx, y)) / divideFactor;
            if (flow > minFlow) flow *= 1 - smooth;
            flow = constrain(flow, 0, remaining);
            add(newMass, x, y, -flow);
            add(newMass, x + dx, y, flow);
            remaining -= flow;
          }
          if (remaining <= 0) break;
        }
        if (remaining <= 0) continue;

        // Up. Only compressed water flows upwards.
        if (mapHeight > 1 && get(blocks, x, y + 1) !== GROUND) {
          flow = remaining - stableBottom(remaining + get(mass, x, y + 1));
          if (flow > minFlow) flow *= 1 - smooth;
          flow = constrain(flow, 0, Math.min(maxSpeed, remaining));
          add(newMass, x, y, -flow);
          add(newMass, x, y + 1, flow);
          remaining -= flow;
        }
      }
    }

    // Copy the new mass values to the mass array
    for (let x = 0; x < mapWidth + 2; x++) for (let y = 0; y < mapHeight + 2; y++) set(mass, x, y, get(newMass, x, y));

    // Flag/unflag water blocks
    for (let x = 1; x <= mapWidth; x++) {
      for (let y = 1; y <= mapHeight; y++) {
        if (get(blocks, x, y) === GROUND) continue;
        set(blocks, x, y, get(mass, x, y) > minMass ? WATER : AIR);
      }
    }

    if (!wrap) {
      // Remove any water that has left the map
      for (let x = 0; x < mapWidth + 2; x++) { set(mass, x, 0, 0); set(mass, x, mapHeight + 1, 0); }
      for (let y = 1; y < mapHeight + 1; y++) { set(mass, 0, y, 0); set(mass, mapWidth + 1, y, 0); }
    }
  }

  function paint(mx, my, mode) {
    set(blocks, mx, my, mode);
    const v = mode === WATER ? maxMass : 0;
    set(mass, mx, my, v);
    set(newMass, mx, my, v);
  }

  function draw(ctx, bw, bh) {
    const sx = (x) => x * bw;
    const sy = (y) => (mapHeight - y) * bh;
    const block = (x, y, color, filled) => {
      const top = sy(y - 1 + filled);
      ctx.fillStyle = color;
      ctx.fillRect(sx(x - 1), top, bw, sy(y - 1) - top);
    };
    let total = 0;
    for (let x = 1; x <= mapWidth; x++) {
      for (let y = 1; y <= mapHeight; y++) {
        const m = get(mass, x, y);
        total += m;
        if (get(blocks, x, y) === WATER) {
          if (m < minDraw) continue; // skip cells that contain very little water
          if (m < maxMass) {
            // A partly full block: its height depends on the amount of water in it.
            block(x, y, waterColor(0), 1);
            if (get(mass, x, y + 1) >= minDraw) block(x, y, waterColor(get(mass, x, y + 1)), 1);
            block(x, y, waterColor(m), m);
          } else {
            block(x, y, waterColor(m), 1);
          }
        } else {
          block(x, y, blockColors[get(blocks, x, y)], 1);
        }
      }
    }
    return total;
  }

  init();
  return { init, clear, step, paint, draw };
}

export function WaterSim({ mapWidth = 32, mapHeight = 32, width = 600, height = 600, wrap = false, initialMap }) {
  const canvas = useRef(null);
  const sim = useRef(null);
  const [paused, setPaused] = useState(true);
  const [mode, setMode] = useState(WATER);
  const [smoothing, setSmoothing] = useState(0.5);
  const [total, setTotal] = useState(0);
  const live = useRef({});
  live.current = { paused, mode, smoothing };

  useEffect(() => {
    const c = canvas.current, ctx = c.getContext('2d');
    sim.current = createSim({ mapWidth, mapHeight, wrap, initialMap });
    const bw = Math.floor(c.width / mapWidth), bh = Math.floor(c.height / mapHeight);
    let pointer = null, raf = 0, shown = -1;

    const cell = (e) => {
      const r = c.getBoundingClientRect();
      const px = ((e.clientX - r.left) * c.width) / r.width, py = ((e.clientY - r.top) * c.height) / r.height;
      return [constrain(Math.floor(px / bw) + 1, 1, mapWidth), constrain(mapHeight - Math.floor(py / bh), 1, mapHeight)];
    };
    const down = (e) => { pointer = e; c.setPointerCapture(e.pointerId); };
    const move = (e) => { if (pointer) pointer = e; };
    const up = () => { pointer = null; };
    const menu = (e) => e.preventDefault();
    c.addEventListener('pointerdown', down);
    c.addEventListener('pointermove', move);
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('contextmenu', menu);

    const frame = () => {
      const { paused, mode, smoothing } = live.current;
      if (pointer) sim.current.paint(...cell(pointer), mode);
      if (!paused) sim.current.step(smoothing);
      const t = sim.current.draw(ctx, bw, bh);
      const rounded = Math.round(t * 100);
      if (rounded !== shown) { shown = rounded; setTotal(t); }
      raf = requestAnimationFrame(frame);
    };
    frame();
    return () => {
      cancelAnimationFrame(raf);
      c.removeEventListener('pointerdown', down);
      c.removeEventListener('pointermove', move);
      c.removeEventListener('pointerup', up);
      c.removeEventListener('pointercancel', up);
      c.removeEventListener('contextmenu', menu);
    };
  }, [mapWidth, mapHeight, wrap]);

  const nextMode = { [WATER]: AIR, [AIR]: GROUND, [GROUND]: WATER };

  return (
    <div class="island">
      <div class="island-controls">
        <button class="btn" type="button" onClick={() => setPaused(!paused)}>
          <Icon svg={paused ? playIcon : pauseIcon} />{paused ? 'Start' : 'Pause'}
        </button>
        <button class="btn" type="button" onClick={() => sim.current.init()}><Icon svg={resetIcon} />Reset</button>
        <button class="btn" type="button" onClick={() => sim.current.clear()}><Icon svg={clearIcon} />Clear</button>
        <button class="btn" type="button" onClick={() => setMode(nextMode[mode])}><Icon svg={editIcon} />Edit mode: {MODE_NAMES[mode]}</button>
        <span class="stat">Total mass: {total.toFixed(2)}</span>
      </div>
      <label>
        Smoothing factor
        <input type="range" min="0" max="1" step="0.0001" value={smoothing} onInput={(e) => setSmoothing(Number(e.currentTarget.value))} />
        <span class="stat">{Number(smoothing).toFixed(2)}</span>
      </label>
      <canvas ref={canvas} width={width} height={height} />
    </div>
  );
}
