'use strict';
(() => {
  const el = (id) => document.getElementById('soil-' + id);
  const plot = el('plot'),
    depth = el('depth'),
    from = el('start'),
    through = el('end');
  const graph = el('graph'),
    canvas = el('chart'),
    pointer = el('pointer'),
    download = el('download');
  const ctx = canvas.getContext('2d'),
    overlay = pointer.getContext('2d');
  const plots = ['SP1', 'SP2', 'SP3', 'SP4', 'SP5'];
  const colors = ['#f3c575', '#7bc6ff', '#a9e0ab', '#e9a7d3', '#dbceff'];
  const palette = ['fff2bb', 'a9dbb0', '48bbaa', '247ca4', '3c4993', '35205e'].map((x) =>
    x.match(/../g).map((v) => parseInt(v, 16)),
  );
  const method = { F: 'factory', S: 'soil-specific', '?': 'unknown', M: 'mixed', '-': 'missing' };
  const DAY = 86400000,
    HOUR = 3600000;
  const iso = (t) => new Date(t).toISOString().slice(0, 10);
  const time = (t) => new Date(t).toISOString().slice(11, 16);
  const dateLabel = (t, year = true) =>
    new Date(t).toLocaleDateString('en-US', {
      timeZone: 'UTC',
      month: 'short',
      day: 'numeric',
      year: year ? 'numeric' : undefined,
    });
  const json = async (name) => {
    const r = await fetch('dashboard/data/soil/' + name, { cache: 'no-cache' });
    if (!r.ok) throw Error(name);
    return r.json();
  };
  const cache = new Map();
  let meta,
    first,
    last,
    view,
    geom,
    drag,
    cursor,
    request = 0;
  const selected = () => plot.selectedIndex * 8 + depth.selectedIndex;
  function color(v) {
    if (v == null) return '#0d2125';
    const a = Math.max(0, Math.min(5, (10 * v) / meta.scale)),
      k = Math.min(4, Math.floor(a));
    return (
      'rgb(' + palette[k].map((n, i) => Math.round(n + (a - k) * (palette[k + 1][i] - n))).join(',') + ')'
    );
  }
  function size(c) {
    const ratio = Math.max(devicePixelRatio, 1);
    c.width = Math.round(graph.clientWidth * ratio);
    c.height = Math.round(graph.clientHeight * ratio);
    c.getContext('2d').setTransform(ratio, 0, 0, ratio, 0, 0);
  }
  function draw() {
    if (!view || !graph.clientWidth) return;
    size(canvas);
    size(pointer);
    const { start, step, n, v, c } = view;
    const w = graph.clientWidth,
      h = graph.clientHeight,
      l = 46,
      r = w - 8,
      top = 8,
      bottom = h - 29;
    const row = Math.floor((h - 80) / 15),
      line = top + 8 * row + 32;
    const x = (i) => l + ((r - l) * i) / n;
    const series = plots.map((_, p) => p * 8 + depth.selectedIndex);
    const max = Math.max(
      0.3,
      Math.ceil((Math.max(...series.map((j) => Math.max(...v[j]))) / meta.scale) * 10) / 10,
    );
    const y = (a) => bottom - ((bottom - line) * a) / max;
    geom = { w, h, l, r, top, bottom, row, x, series };
    ctx.font = '11px system-ui';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#0d2125';
    ctx.fillRect(l, top, r - l, row * 8);
    for (let j = 0; j < 8; j++) {
      const k = plot.selectedIndex * 8 + j,
        Y = top + j * row;
      ctx.fillStyle = j === depth.selectedIndex ? '#ffe5a2' : '#c4d4d2';
      ctx.fillText(meta.depths[j] + ' cm', l - 7, Y + row / 2);
      // Compress long records by pixel without treating missing values as zero.
      const cols = Math.min(n, Math.floor((r - l) * devicePixelRatio));
      for (let a = 0; a < cols; a++) {
        let sum = 0,
          count = 0;
        const i = Math.floor((a * n) / cols),
          end = Math.floor(((a + 1) * n) / cols);
        for (let b = i; b < end; b++)
          if (v[k][b] != null) {
            sum += v[k][b];
            count++;
          }
        if (count) {
          ctx.fillStyle = color(sum / count);
          ctx.fillRect(x(i), Y, x(end) - x(i) + 0.4, row - 1);
        }
      }
    }
    ctx.strokeStyle = '#ffe5a2';
    ctx.strokeRect(l + 0.5, top + depth.selectedIndex * row + 0.5, r - l - 1, row - 1);
    ctx.fillStyle = '#eef1e9';
    ctx.textAlign = 'left';
    ctx.font = '12px system-ui';
    ctx.fillText('All plots at ' + depth.value + ' cm  ·  m³/m³', l, line - 16);
    ctx.font = '11px system-ui';
    ctx.textAlign = 'right';
    for (let j = 0; j <= 3; j++) {
      const yy = y((j * max) / 3);
      ctx.fillStyle = '#b8cfce';
      ctx.fillText(((j * max) / 3).toFixed(2), l - 7, yy);
      ctx.fillStyle = '#365055';
      ctx.fillRect(l, yy, r - l, 1);
    }
    const ticks = Math.max(2, Math.floor((r - l) / 105));
    for (let k = 0; k <= ticks; k++) {
      const i = Math.round(((n - 1) * k) / ticks),
        t = start + step * i;
      const txt =
        n * step <= DAY
          ? time(t)
          : n * step <= 4 * DAY
            ? dateLabel(t, false) + ' ' + time(t)
            : n * step <= 365 * DAY
              ? dateLabel(t, false)
              : iso(t).slice(0, 7);
      ctx.textAlign = k === 0 ? 'left' : k === ticks ? 'right' : 'center';
      ctx.fillStyle = '#b8cfce';
      ctx.fillText(txt, l + ((r - l) * k) / ticks, bottom + 16);
    }
    // Draw the selected plot last, never joining separate calibration periods or gaps.
    for (const j of series.slice().sort((a, b) => Number(a === selected()) - Number(b === selected()))) {
      const active = j === selected();
      ctx.globalAlpha = active ? 1 : 0.76;
      ctx.lineWidth = active ? 2 : 1.2;
      ctx.strokeStyle = ctx.fillStyle = colors[Math.floor(j / 8)];
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        if (v[j][i] == null) continue;
        const xx = x(i + 0.5),
          yy = y(v[j][i] / meta.scale);
        if (i && v[j][i - 1] != null && c[j][i] === c[j][i - 1]) ctx.lineTo(xx, yy);
        else {
          ctx.moveTo(xx, yy);
          ctx.fillRect(xx - 1, yy - 1, 2, 2);
        }
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    inspect(cursor ?? n - 1);
  }
  function inspect(i) {
    if (!view || !geom) return;
    const { w, h, x, top, bottom, series } = geom,
      { v, c, n, start, step } = view;
    cursor = Math.max(0, Math.min(i, n - 1));
    overlay.clearRect(0, 0, w, h);
    if (drag) {
      overlay.fillStyle = '#fff3';
      overlay.fillRect(x(drag.i), top, x(cursor) - x(drag.i), bottom - top);
    }
    overlay.fillStyle = '#fffc';
    overlay.fillRect(x(cursor + 0.5), top, 1, bottom - top);
    const t = start + cursor * step;
    el('time').textContent = dateLabel(t) + (step === HOUR ? ' · ' + time(t) : '') + ' UTC';
    el('legend').replaceChildren(
      ...series.map((j, p) => {
        const cell = document.createElement('span'),
          swatch = document.createElement('i'),
          b = document.createElement('b');
        swatch.style.background = colors[p];
        const val = v[j][cursor],
          flag = c[j][cursor];
        b.textContent = val == null ? '—' : (val / meta.scale).toFixed(3) + ' ' + flag;
        cell.title =
          method[flag] + (view.count ? ' · ' + view.count[j][cursor] + '/48 valid half-hours' : '');
        cell.append(swatch, plots[p], b);
        return cell;
      }),
    );
  }
  async function load() {
    if (
      !from.value ||
      !through.value ||
      !from.validity.valid ||
      !through.validity.valid ||
      from.value > through.value
    ) {
      el('hint').textContent = 'Select dates within the available record, with From no later than Through.';
      download.disabled = true;
      request++;
      return;
    }
    const epoch = ++request,
      start = from.valueAsNumber,
      end = through.valueAsNumber + DAY;
    const step = end - start <= 60 * DAY ? HOUR : DAY,
      n = (end - start) / step;
    const months = meta.months.filter(
      (d) => d.month >= from.value.slice(0, 7) && d.month <= through.value.slice(0, 7),
    );
    download.disabled = true;
    el('hint').textContent = 'Loading…';
    view = null;
    drag = null;
    el('heading').textContent = plot.value + ' · ' + (step === HOUR ? 'Hourly' : 'Daily') + ' water content';
    for (const btn of el('presets').children) {
      const days = +btn.dataset.period;
      btn.setAttribute(
        'aria-pressed',
        end - DAY === last && start === (days ? last - (days - 1) * DAY : first),
      );
    }
    try {
      const rows = await Promise.all(
        months.map(async (d) => {
          if (step === DAY) return d;
          if (!cache.has(d.month)) {
            const hourly = await json(d.month + '.json?v=' + d.source_id);
            if (hourly.source_id !== d.source_id) throw Error('Mismatched revision');
            cache.set(d.month, hourly);
          }
          return cache.get(d.month);
        }),
      );
      if (epoch !== request) return;
      const skip = (start - Date.parse(rows[0].month + '-01')) / step;
      const v = Array.from({ length: 40 }, (_, j) => rows.flatMap((d) => d.v[j]).slice(skip, skip + n));
      const c = v.map((_, j) =>
        rows
          .map((d) => d.c[j])
          .join('')
          .slice(skip, skip + n),
      );
      const count =
        step === DAY ? v.map((_, j) => rows.flatMap((d) => d.count[j]).slice(skip, skip + n)) : null;
      if (v.some((a) => a.length !== n)) throw Error('Incomplete window');
      view = { start, step, v, c, n, count };
      cursor = n - 1;
      canvas.setAttribute(
        'aria-label',
        el('heading').textContent + ', eight depths and all five plots at ' + depth.value + ' cm',
      );
      draw();
      download.disabled = false;
      download.textContent = (step === DAY ? 'Daily' : 'Hourly') + ' CSV · 40 sensors';
      el('hint').textContent =
        'Select a depth row to compare plots. Drag to zoom. Hourly at 60 days or less. F = factory, S = soil-specific.';
    } catch (e) {
      if (epoch !== request) return;
      size(canvas);
      size(pointer);
      el('legend').replaceChildren();
      el('time').textContent = '';
      el('hint').textContent = 'This period could not load. Refresh to retry.';
    }
  }
  function range(a, b) {
    from.value = iso(a);
    through.value = iso(b);
    load();
  }
  function index(e) {
    const { l, r } = geom;
    return Math.min(
      view.n - 1,
      Math.max(0, Math.floor(((e.clientX - pointer.getBoundingClientRect().left - l) / (r - l)) * view.n)),
    );
  }
  pointer.onpointerdown = (e) => {
    if (!view || !e.isPrimary || e.button !== 0) return;
    drag = { i: index(e), x: e.clientX, y: e.clientY - pointer.getBoundingClientRect().top };
    pointer.setPointerCapture(e.pointerId);
    inspect(drag.i);
  };
  pointer.onpointermove = (e) => {
    if (view && e.isPrimary) inspect(index(e));
  };
  pointer.onpointercancel = () => {
    drag = null;
    inspect(cursor);
  };
  pointer.onpointerup = (e) => {
    if (!view || !drag || !e.isPrimary) return;
    const a = drag,
      b = index(e);
    drag = null;
    if (Math.abs(a.x - e.clientX) > 7) {
      const t = (i) => view.start + i * view.step;
      range(t(Math.min(a.i, b)), t(Math.max(a.i, b)));
      return;
    }
    const j = Math.floor((a.y - geom.top) / geom.row);
    if (j >= 0 && j < 8) {
      depth.selectedIndex = j;
      canvas.setAttribute(
        'aria-label',
        el('heading').textContent + ', eight depths and all five plots at ' + depth.value + ' cm',
      );
      draw();
    }
    inspect(b);
  };
  pointer.onkeydown = (e) => {
    if (view && ['ArrowLeft', 'ArrowRight'].includes(e.key)) {
      e.preventDefault();
      inspect(cursor + (e.key === 'ArrowLeft' ? -1 : 1));
    }
  };
  download.onclick = () => {
    if (!view) return;
    const { v, c, start, step, n } = view;
    const labels = plots.flatMap((p) => meta.depths.map((z) => p + '_' + z + 'cm'));
    const rows = [['start_UTC', ...labels, ...labels.map((s) => s + '_cal')].join(',')];
    for (let i = 0; i < n; i++)
      rows.push(
        [
          new Date(start + step * i).toISOString(),
          ...v.map((a) => (a[i] == null ? '' : a[i] / meta.scale)),
          ...c.map((a) => a[i]),
        ].join(','),
      );
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([rows.join('\r\n') + '\r\n'], { type: 'text/csv' }));
    a.download =
      'SOAP_VWC_' + (step === HOUR ? 'hourly' : 'daily') + '_' + from.value + '_' + through.value + '.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  async function init() {
    meta = await json('daily.json');
    const m = meta.months.at(-1);
    first = Date.parse(meta.months[0].month + '-01');
    last = Date.parse(m.month + '-01') + (m.v[0].length - 1) * DAY;
    const status = el('status');
    status.textContent =
      iso(first).slice(0, 7) +
      ' – ' +
      iso(last).slice(0, 7) +
      ' · ' +
      (m.release === 'PROVISIONAL' ? 'Latest month provisional' : 'Monthly publication');
    json('status.json')
      .then((s) => {
        if (s.status !== 'ok') status.textContent += ' · Update failed, previous data shown';
      })
      .catch(() => {});
    const split = meta.months.find((d) => d.soil_specific_field)?.month;
    el('cal').textContent =
      (split && split !== meta.months[0].month
        ? 'Before ' +
          split +
          ', NEON reported one series per probe. Calibration varied by sensor and date. From ' +
          split +
          ' onward, this view uses the soil-specific mean. '
        : 'This view uses the soil-specific mean. ') +
      'Calibration changes can cause abrupt shifts. Compare like calibrations. Lines break at changes.';
    for (const z of meta.depths) depth.add(new Option(z + ' cm', z));
    for (const d of [from, through]) {
      d.min = iso(first);
      d.max = iso(last);
      d.onchange = load;
    }
    for (const b of el('presets').children)
      b.onclick = () => range(+b.dataset.period ? last - (+b.dataset.period - 1) * DAY : first, last);
    plot.onchange = depth.onchange = load;
    el('view').hidden = false;
    new ResizeObserver(draw).observe(graph);
    range(last - 364 * DAY, last);
  }
  init().catch(() => {
    el('status').textContent = 'Soil moisture data could not load. Refresh to retry.';
  });
})();
