// The Pi supplies all forecast statistics. This view only selects and converts them.
(() => {
  const el = name => document.getElementById('fc-' + name);
  const set = (name, text) => { el(name).textContent = text; };
  const state = {metric: 'total'};
  const plot = el('plot');
  const svg = el('chart');
  const picker = el('model');
  const colors = ['#f6c462','#ff9483','#b4a3ff','#85df9b','#6baaff','#eba6ce','#ccdc80',
                  '#e3edee','#f6c462','#ff9483','#a5cfef','#85df9b','#b4a3ff'];
  const formatter = options => new Intl.DateTimeFormat('en-US', {
    timeZone:'America/Los_Angeles', month:'short', day:'numeric', ...options
  });
  const stamp = formatter({hour:'numeric', minute:'2-digit', timeZoneName:'short'});
  const day = formatter({});
  let data, current, layout, selected;
  const dateAt = step => new Date(Date.parse(data.start) + step * data.step * 3600000);
  const temp = () => state.metric === 'temp';
  const metric = () => unitSystem === 'metric';
  const unit = () => temp() ? (metric() ? '°C' : '°F') : (metric() ? 'mm' : 'in');
  const convert = value => metric() ? value : (temp() ? value * 1.8 + 32 : value / 25.4);
  const format = value => value == null ? '—' : convert(value).toFixed(temp() || metric() ? 1 : 2) + ' ' + unit();
  const percent = value => value == null ? '—' : Math.round(value) + '%';
  const isEnsemble = model => model.members.length > 1;
  const duration = m => (m.mm.length * data.step / 24) + ' d';

  function node(tag, attrs, text) {
    const item = document.createElementNS(svg.namespaceURI, tag);
    for (const [key, value] of Object.entries(attrs)) item.setAttribute(key, value);
    if (text != null) item.textContent = text;
    svg.append(item);
    return item;
  }

  function draw() {
    const {n, lines, summary, individual} = current;
    const width = svg.clientWidth, height = svg.clientHeight;
    if (!width) return;
    svg.replaceChildren();
    const left = 42, right = width - 12, top = 19, base = height - 120, bottom = height - 25;
    const dx = (right - left) / n;
    const x = i => left + dx * i;
    const values = [...lines.map(l => l.row), summary].flatMap(r => r[state.metric].slice(0, n).map(convert));
    const min = temp() ? Math.min(...values) : 0;
    const max = Math.max(...values);
    const raw = Math.max(max - min, temp() ? 2 : convert(1)) / 5;
    const power = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].find(v => v * power >= raw) * power;
    const lo = Math.floor(min / step), hi = Math.max(lo + 2, Math.ceil(max / step));
    const y = v => base - (base - top) * (v / step - lo) / (hi - lo);
    const py = v => bottom - v * .69;
    const grid = (x1,y1,x2,y2) => node('line',{x1,y1,x2,y2,stroke:'#365159','stroke-width':0.7});
    const label = (pos, level, text, anchor='end') => node('text',{x:pos,y:level,'text-anchor':anchor},text);
    for (let i = lo; i <= hi; i++) {
      grid(left,y(i*step),right,y(i*step));
      label(left-6,y(i*step)+4,Number((i*step).toFixed(3)));
    }
    for (const p of [0,50,100]) {
      grid(left,py(p),right,py(p));
      label(left-6,py(p)+4,p + '%');
    }
    const spacing = 2 * Math.ceil(70 / (dx * 2));
    const ticks = [0];
    for (let i = spacing; i < n; i += spacing) {
      if ((n-i)*dx >= 60) ticks.push(i);
    }
    ticks.push(n);
    for (const i of ticks) {
      grid(x(i),top,x(i),base);
      label(x(i),height-6,day.format(dateAt(i)),i === n ? 'end' : i ? 'middle' : 'start');
    }
    function path(row, color, thickness, opacity, dashed=false) {
      const points = row[state.metric].slice(0,n).map((v,i) => [x(i+1),y(convert(v))]);
      if (state.metric === 'total') points.unshift([left,base]);
      if (points.length === 1) node('circle',{cx:points[0][0],cy:points[0][1],r:3,fill:color});
      return node('polyline',{points:points.join(' '),stroke:color,fill:'none',opacity,
        'stroke-width':thickness,'stroke-dasharray':dashed ? '5 3' : 'none','stroke-linejoin':'round'});
    }
    for (const line of lines) {
      line.element = path(line.row,line.color,individual ? 1 : 1.65,individual ? (current.model ? .36 : .14) : .9,line.dashed);
    }
    path(summary,'#63dbea',3.5,1);
    for (let i=0; i<n; i++) {
      const c = summary.cloud[i], w = summary.wet[i];
      if (c != null) node('rect',{x:x(i),y:py(c),width:dx,height:bottom-py(c),fill:'#91aab4',opacity:.45});
      if (w != null) node('rect',{x:x(i)+dx*.14,y:py(w),width:dx*.72,height:bottom-py(w),fill:'#c0ec94',rx:1.5});
    }
    const cursor = node('line',{y1:top,y2:bottom,stroke:'#eff7fb','stroke-dasharray':'3 3',opacity:.75});
    const dot = node('circle',{r:4,fill:'#63dbea',stroke:'#10282f','stroke-width':1.5});
    layout = {x,y,dx,left,base,cursor,dot};
    inspect(selected);
  }

  function inspect(i) {
    const {n, lines, summary, model, individual} = current;
    selected = Math.max(0,Math.min(n-1,i));
    const {cursor,dot,x,y} = layout;
    const v = summary[state.metric][selected];
    const end = stamp.format(dateAt(selected+1));
    cursor.setAttribute('x1',x(selected+1));
    cursor.setAttribute('x2',x(selected+1));
    dot.setAttribute('cx',x(selected+1));
    dot.setAttribute('cy',y(convert(v)));
    set('time',end);
    set('value',format(v));
    const visible = lines.map(l => l.row[state.metric][selected]).filter(v => v != null);
    const range = format(Math.min(...visible)) + ' – ' + format(Math.max(...visible));
    set('spread',visible.length > 1 ? (individual ? 'Members  ' : 'Models  ') + range : '');
    const count = summary.count[selected];
    const type = temp() ? '12 h mean temp.' : state.metric === 'mm' ? '12 h precip.' : 'Total precip.';
    set('label',type + (model ? (isEnsemble(model) ? ' · member mean' : '') : ' · blend'));
    set('cloud','Cloud cover ' + percent(summary.cloud[selected]));
    set('wet','12 h ' + (metric() ? '≥0.254 mm ' : '≥0.01 in ') + percent(summary.wet[selected]));
    el('wet').hidden = summary.wet[selected] == null;
    plot.setAttribute('aria-valuenow',selected+1);
    plot.setAttribute('aria-valuetext',end + ', ' + format(v));
    for (const line of lines) {
      if (!line.readout) continue;
      const value = line.row[state.metric][selected];
      line.readout.classList.toggle('ended',value == null);
      line.readout.textContent = value == null ? 'Ends at ' + duration(line.row) : format(value);
    }
    if (individual && lines.length > 1) {
      set('min',format(Math.min(...visible)));
      set('max',format(Math.max(...visible)));
      set('count',visible.length);
    }
    const note = model ? model.name + ' · ' + duration(model) + ' available. ' +
      (isEnsemble(model) ? count + ' members. The thick line shows their mean.' : 'Single forecast. No member probabilities.')
      : 'The thick line combines ' + count + ' ensemble systems in the selected 12 hours. ' +
        (individual ? 'Thin lines show individual members.' : 'Solid lines show ensemble means. Dashed lines show individual forecasts and NBM.');
    set('note',note + ' ' + (data.unavailable.length ? 'Unavailable today · ' + data.unavailable.join(', ') : ''));
  }

  function legend() {
    const panel = el('models');
    panel.replaceChildren();
    const add = (tag, text) => {
      const item = document.createElement(tag);
      item.textContent = text;
      panel.append(item);
      return item;
    };
    if (current.individual) {
      add('h3',current.model?.name || 'All ensemble members');
      if (current.lines.length > 1) {
        for (const [id, title] of [['count','Members at this time'],['min','Minimum'],['max','Maximum']]) {
          const line = add('div',title);
          line.className = 'fc-stat';
          const value = document.createElement('b');
          value.id = 'fc-' + id;
          line.append(value);
        }
      }
      add('p','Move across the chart or use the arrow keys to read each 12-hour interval.');
      const back = add('button','← Compare all models');
      back.className='fc-back';
      back.onclick = () => { picker.value='all'; render(); picker.focus(); };
      return;
    }
    for (const ensemble of [true,false]) {
      add('h3',ensemble ? 'Ensemble means' : 'Individual forecasts & NBM');
      for (const line of current.lines.filter(l => isEnsemble(l.row) === ensemble)) {
        const m = line.row;
        const button = add('button',m.name);
        const key = document.createElement('i');
        key.style.setProperty('--series',line.color);
        button.prepend(key);
        if (!ensemble) button.className='single';
        button.title = 'View ' + m.name + ' · ' + duration(m);
        line.readout = document.createElement('b');
        button.append(line.readout);
        button.onpointerenter = () => line.element.setAttribute('stroke-width',3.6);
        button.onpointerleave = () => line.element.setAttribute('stroke-width',1.65);
        button.onclick = () => { picker.value=m.id; render(); plot.focus({preventScroll:true}); };
      }
    }
  }

  function render() {
    if (!data) return;
    const model = data.models.find(m => m.id === picker.value);
    const summary = model || data.blend;
    const n = Math.min(summary.mm.length, Number(el('days').value)*24/data.step);
    const individual = picker.value !== 'all';
    const lines = individual ?
      (model ? [model] : data.models.filter(isEnsemble)).flatMap(m => m.members.map(row => ({row,color:'#93c9eb'}))) :
      data.models.map((row,i) => ({row,color:colors[i],dashed:!isEnsemble(row)}));
    current = {model,summary,n,lines,individual};
    selected = n-1;
    plot.setAttribute('aria-valuemax',n);
    set('period','Start · ' + stamp.format(dateAt(0)) + ' · ' + (n*data.step/24) + (n === 2 ? ' day' : ' days'));
    for (const button of el('units').querySelectorAll('button')) {
      button.setAttribute('aria-pressed',button.dataset.value === unitSystem);
      button.textContent = button.dataset.value === 'us' ? (temp() ? '°F' : 'in') : (temp() ? '°C' : 'mm');
    }
    legend();
    draw();
  }

  function point(event) {
    if (!layout) return;
    const rect = svg.getBoundingClientRect();
    const step = (event.clientX - rect.left - layout.left) / layout.dx;
    const onBars = event.clientY - rect.top > layout.base;
    inspect(onBars ? Math.floor(step) : Math.round(step)-1);
  }
  plot.addEventListener('pointermove',point);
  plot.addEventListener('pointerdown',point);
  plot.addEventListener('keydown', event => {
    const index = {ArrowLeft:selected-1,ArrowRight:selected+1,Home:0,End:current.n-1}[event.key];
    if (index != null) { event.preventDefault(); inspect(index); }
  });
  new ResizeObserver(() => { if (current) draw(); }).observe(svg);
  picker.onchange = el('days').onchange = render;
  activateGroup('fc-metric',state,'metric',render);
  el('units').onclick = event => {
    const choice = event.target.closest('button')?.dataset.value;
    if (choice) document.querySelector('#unit-toggle [data-value="'+choice+'"]').click();
  };
  document.getElementById('unit-toggle').addEventListener('click',() => {
    const i = selected;
    render();
    if (layout) inspect(i);
  });

  fetchWeatherFile('./forecast.json').then(forecast => {
    data = forecast;
    const delayed = Date.now() - Date.parse(data.retrieved) > 36*3600000;
    set('status',(delayed ? 'Update delayed · last retrieved ' : 'Updated daily · retrieved ') + stamp.format(new Date(data.retrieved)));
    el('status').classList.toggle('delayed',delayed);
    for (const m of data.models) picker.add(new Option(m.name + ' · ' + duration(m),m.id));
    el('content').hidden = false;
    render();
  }).catch(error => {
    console.error(error);
    el('content').hidden = true;
    set('status','Forecast unavailable. Please check again later.');
  });
})();
