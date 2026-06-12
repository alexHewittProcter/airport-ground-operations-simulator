// DOM overlay UI: HUD, panels, modals, screens, popups and alerts.
// All content is generated from internal simulation state.

import {
  GAME, AC_STATUS, TASK_STATUS, VEH_STATUS, VEHICLE_TYPES, UPGRADES, SCENARIOS,
} from './constants.js';
import { STAFF_LABELS } from './staff.js';
import { fmtTime, fmtMoney, clamp } from './utils.js';

const $ = (sel) => document.querySelector(sel);

export class UIManager {
  constructor(audio, save) {
    this.audio = audio;
    this.save = save;
    this.game = null;
    this.labelLayer = $('#labels');
    this.fxLayer = $('#fx-layer');
    this.activeTab = 'flights';
    this.upgradesOpen = false;
    this._repPopupCount = 0;
  }

  bind(game) {
    this.game = game;
    document.addEventListener('pointerdown', () => this.audio.unlock(), { capture: true });
    document.addEventListener('click', (e) => this._onClick(e));
    this._renderScenarioCards();
    this._updateAudioButton();
  }

  // --------------------------------------------------------------- events

  _onClick(e) {
    const el = e.target.closest('[data-act], .tab');
    if (!el) return;
    const g = this.game;

    if (el.classList.contains('tab')) {
      this.activeTab = el.dataset.tab;
      document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t === el));
      this.refresh();
      this.audio.click();
      return;
    }

    const act = el.dataset.act;
    this.audio.click();
    switch (act) {
      case 'to-scenarios': g.setState('SCENARIO_SELECT'); this._renderScenarioCards(); break;
      case 'back-menu': case 'menu': g.setState('MAIN_MENU'); this._renderMenuProgress(); break;
      case 'quit-menu': g.quitToMenu(); this._renderMenuProgress(); break;
      case 'scenario': {
        const sc = SCENARIOS.find((s) => s.id === el.dataset.id);
        if (sc) g.start(sc);
        break;
      }
      case 'pause': g.togglePause(); break;
      case 'speed': g.setSpeed(Number(el.dataset.i)); break;
      case 'heatmap': g.cycleHeatmap(); break;
      case 'open-upgrades': this.upgradesOpen = true; $('#modal-upgrades').classList.remove('hidden'); this._renderUpgrades(); break;
      case 'close-upgrades': this.upgradesOpen = false; $('#modal-upgrades').classList.add('hidden'); break;
      case 'buy': g.upgrades.buy(el.dataset.up); this._renderUpgrades(); this.refresh(); break;
      case 'toggle-audio': {
        const on = !this.audio.enabled;
        this.audio.setEnabled(on);
        this.save.setSetting('audio', on);
        this._updateAudioButton();
        break;
      }
      case 'auto-all': {
        const n = g.autoAssignAll();
        g.addAlert('info', n ? `Auto-assigned ${n} task(s)/gate(s).` : 'Nothing to auto-assign (no idle resources or pending work).');
        this.refresh();
        break;
      }
      case 'select-ac': { const ac = g.aircraft.find((a) => a.id === Number(el.dataset.id)); if (ac) { g.select(ac); g.cameraCtrl.focusOn(ac.position.x, ac.position.z); } break; }
      case 'select-veh': { const v = g.vehicles.find((x) => x.id === Number(el.dataset.id)); if (v) { g.select(v); g.cameraCtrl.focusOn(v.position.x, v.position.z); } break; }
      case 'select-gate': { const gt = g.map.gates.find((x) => x.id === el.dataset.id); if (gt) { g.select(gt); g.cameraCtrl.focusOn(gt.x, gt.z); } break; }
      case 'follow': g.followSelected(); break;
      case 'auto-gate': {
        const ac = g.selected;
        if (ac && ac.assignGate) {
          if (!g.autoAssignGate(ac)) g.addAlert('warn', `No free compatible gate for ${ac.callsign}.`);
          this.refresh();
        }
        break;
      }
      case 'assign-gate': {
        const ac = g.selected;
        const gate = g.map.gates.find((x) => x.id === el.dataset.gate);
        if (ac && gate && ac.assignGate && !ac.assignGate(gate)) {
          g.addAlert('warn', `Gate ${gate.id} cannot take ${ac.callsign}.`);
        }
        this.refresh();
        break;
      }
      case 'assign-ac-gate': {
        const ac = g.aircraft.find((a) => a.id === Number(el.dataset.id));
        const gate = g.map.gates.find((x) => x.id === el.dataset.gate);
        if (ac && gate && !ac.assignGate(gate)) {
          g.addAlert('warn', `Gate ${gate.id} cannot take ${ac.callsign}.`);
        }
        this.refresh();
        break;
      }
      case 'auto-task': {
        const task = this._findTask(Number(el.dataset.task));
        if (task && !g.autoAssignTask(task)) g.addAlert('warn', `No idle ${VEHICLE_TYPES[task.requiredVehicleType].name} available.`);
        this.refresh();
        break;
      }
      case 'assign-veh': {
        const task = this._findTask(Number(el.dataset.task));
        const veh = g.vehicles.find((v) => v.id === Number(el.dataset.veh));
        if (task && veh) veh.assignTask(task);
        this.refresh();
        break;
      }
      case 'upgrade-gate': g.upgrades.buy('gate_upsize'); this.refresh(); break;
      case 'toggle-left': $('#left-panel').classList.toggle('collapsed'); break;
      case 'toggle-right': $('#right-panel').classList.toggle('collapsed'); break;
      default: break;
    }
  }

  _findTask(id) {
    for (const ac of this.game.aircraft) {
      const t = ac.tasks.find((x) => x.id === id);
      if (t) return t;
    }
    return null;
  }

  _updateAudioButton() {
    $('#btn-audio').textContent = this.audio.enabled ? '🔊' : '🔇';
  }

  // --------------------------------------------------------------- states

  onStateChange(state) {
    const inSim = state === 'ACTIVE_SIMULATION' || state === 'PAUSED';
    document.querySelectorAll('.hud').forEach((el) => el.classList.toggle('hidden', !inSim));
    $('#screen-menu').classList.toggle('hidden', state !== 'MAIN_MENU' && state !== 'BOOT');
    $('#screen-scenarios').classList.toggle('hidden', state !== 'SCENARIO_SELECT');
    $('#screen-report').classList.toggle('hidden', state !== 'END_OF_DAY' && state !== 'VICTORY' && state !== 'DEFEAT');
    if (!inSim) $('#modal-upgrades').classList.add('hidden');
    $('#btn-pause').classList.toggle('paused', state === 'PAUSED');
    $('#btn-pause').textContent = state === 'PAUSED' ? '▶' : '⏸';
    if (state === 'MAIN_MENU') this._renderMenuProgress();
  }

  setHeatmapLabel(mode) {
    $('#btn-heatmap').textContent = `🗺 ${mode}`;
  }

  // --------------------------------------------------------------- screens

  _renderMenuProgress() {
    const d = this.save.data;
    const done = d.completedScenarios.length;
    $('#menu-progress').textContent = done
      ? `Scenarios completed: ${done}/${SCENARIOS.length} · Persistent tech unlocked: ${d.unlockedUpgrades.length}`
      : 'No scenarios completed yet — start with the Small Regional Airport.';
  }

  _renderScenarioCards() {
    const wrap = $('#scenario-cards');
    const d = this.save.data;
    wrap.innerHTML = SCENARIOS.map((s) => {
      const best = d.bestScores[s.id];
      const done = d.completedScenarios.includes(s.id);
      return `<div class="scen-card" data-act="scenario" data-id="${s.id}">
        <h3>${done ? '✅ ' : ''}${s.name}</h3>
        <span class="s-diff ${s.difficulty}">${s.difficulty.toUpperCase()}</span>
        <p>${s.desc}</p>
        <div class="s-meta">${s.gates.length} gates · ${s.flights.count} scheduled flights · ${Math.round(s.dayLength / 60)}h day<br/>
        Goal: ${s.requiredFlights} flights handled, reputation ≥ ${s.minReputation}</div>
        ${best ? `<div class="s-best">Best score: ${best.toLocaleString()}</div>` : ''}
      </div>`;
    }).join('');
  }

  renderReport(r) {
    const k = r.kpi;
    $('#report-card').innerHTML = `
      <h2>End of Day Report — ${r.scenario.name}</h2>
      <div class="verdict ${r.won ? 'win' : 'loss'}">${r.won ? 'SCENARIO COMPLETE' : 'SCENARIO FAILED'}</div>
      <p class="muted">${r.summary}</p>
      <div class="report-grid">
        <div class="report-cell"><div class="rc-k">Flights handled</div><div class="rc-v">${k.flightsHandled} / ${r.scenario.requiredFlights}</div></div>
        <div class="report-cell"><div class="rc-k">On-time performance</div><div class="rc-v">${Math.round(k.onTimePerformance * 100)}%</div></div>
        <div class="report-cell"><div class="rc-k">Average delay</div><div class="rc-v">${k.averageDelay.toFixed(1)} min</div></div>
        <div class="report-cell"><div class="rc-k">Average turnaround</div><div class="rc-v">${Math.round(k.averageTurnaround)} min</div></div>
        <div class="report-cell"><div class="rc-k">Cancelled flights</div><div class="rc-v">${k.cancelledFlights}</div></div>
        <div class="report-cell"><div class="rc-k">Emergencies handled</div><div class="rc-v">${k.emergenciesHandled}</div></div>
        <div class="report-cell"><div class="rc-k">Profit</div><div class="rc-v">${fmtMoney(k.totalProfit)}</div></div>
        <div class="report-cell"><div class="rc-k">Closing balance</div><div class="rc-v">${fmtMoney(r.money)}</div></div>
        <div class="report-cell"><div class="rc-k">Final reputation</div><div class="rc-v">${Math.round(k.reputation)}</div></div>
        <div class="report-cell"><div class="rc-k">Score</div><div class="rc-v">${r.score.toLocaleString()}</div></div>
      </div>
      <button class="btn primary big" data-act="scenario" data-id="${r.scenario.id}">↻ Replay Scenario</button>
      <button class="btn big" data-act="to-scenarios">Scenarios</button>
      <button class="btn big" data-act="menu">Main Menu</button>`;
  }

  // --------------------------------------------------------------- popups

  moneyPopup(amount, pos) {
    const el = document.createElement('div');
    el.className = 'popup money';
    el.textContent = `+${fmtMoney(amount)}`;
    el.style.left = `${pos && pos.visible ? pos.x : window.innerWidth / 2}px`;
    el.style.top = `${pos && pos.visible ? pos.y : 120}px`;
    this.fxLayer.appendChild(el);
    setTimeout(() => el.remove(), 1900);
  }

  repPopup(delta, reason) {
    if (!reason || Math.abs(delta) < 0.5 || this._repPopupCount > 4) return;
    this._repPopupCount++;
    const el = document.createElement('div');
    el.className = `popup ${delta > 0 ? 'rep-up' : 'rep-down'}`;
    el.textContent = `${delta > 0 ? '+' : ''}${Math.round(delta)} ⭐ ${reason}`;
    el.style.left = '50%';
    el.style.top = `${88 + this._repPopupCount * 22}px`;
    this.fxLayer.appendChild(el);
    setTimeout(() => { el.remove(); this._repPopupCount--; }, 1900);
  }

  pushAlert(entry) {
    const wrap = $('#alerts');
    if (!wrap) return;
    const el = document.createElement('div');
    el.className = `alert ${entry.type}`;
    el.innerHTML = `<span class="a-time">${fmtTime(entry.time)}</span>${entry.msg}`;
    wrap.appendChild(el);
    while (wrap.children.length > 5) wrap.removeChild(wrap.firstChild);
    setTimeout(() => el.classList.add('fading'), 8000);
    setTimeout(() => el.remove(), 9200);
  }

  // --------------------------------------------------------------- refresh

  refresh() {
    const g = this.game;
    if (!g || !g.scenario || !g.map) return;
    this._renderTopbar();
    this._renderLeft();
    this._renderRight();
    if (this.upgradesOpen) this._renderUpgrades();
    for (const ac of g.aircraft) ac.updateLabel();
  }

  _renderTopbar() {
    const g = this.game;
    const k = g.kpi.live();
    $('#hud-scenario').textContent = g.scenario.name;
    const moneyEl = $('#hud-money');
    moneyEl.textContent = fmtMoney(g.money);
    moneyEl.classList.toggle('neg', g.money < 0);
    $('#hud-rep').textContent = `${Math.round(g.reputation)}/100`;
    $('#hud-time').textContent = `${fmtTime(g.gameTime)}${g.emergencies.stormActive ? ' ⛈' : ''}`;
    $('#hud-flights').textContent = `${k.flightsHandled}/${g.scenario.requiredFlights}`;
    $('#hud-otp').textContent = `${Math.round(k.onTimePerformance * 100)}%`;
    document.querySelectorAll('.tbtn.speed').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.i) === g.speedIdx && !g.paused);
    });
  }

  _statusChip(status) {
    let cls = '';
    if (status === AC_STATUS.READY || status === VEH_STATUS.IDLE || status === 'Open') cls = 'good';
    if (status === AC_STATUS.WAITING || status === TASK_STATUS.WAITING) cls = 'warn';
    if (status === AC_STATUS.CANCELLED || status === VEH_STATUS.BROKEN) cls = 'bad';
    return `<span class="status-chip ${cls}">${status}</span>`;
  }

  _renderLeft() {
    const g = this.game;
    const el = $('#left-content');
    if (this.activeTab === 'flights') el.innerHTML = this._flightsTab();
    else if (this.activeTab === 'vehicles') el.innerHTML = this._vehiclesTab();
    else if (this.activeTab === 'gates') el.innerHTML = this._gatesTab();
    else el.innerHTML = this._kpiTab();
  }

  _flightsTab() {
    const g = this.game;
    const active = g.aircraft.map((ac) => {
      const delay = Math.round(ac.currentDelay());
      return `<div class="row-item ${g.selected === ac ? 'selected' : ''}" data-act="select-ac" data-id="${ac.id}">
        <div class="r-main"><div class="r-title">${ac.callsign} · ${ac.type.name}</div>
        <div class="r-sub">${ac.airline}${ac.gate ? ` · Gate ${ac.gate.id}` : ''} · STD ${fmtTime(ac.scheduledDepartureTime)}</div></div>
        <div class="r-side">${this._statusChip(ac.status)}${delay > GAME.ONTIME_GRACE ? `<div class="status-chip bad">+${delay}m</div>` : ''}</div>
      </div>`;
    }).join('');
    const upcoming = g.schedule.upcomingArrivals(8).map((f) => `
      <div class="row-item">
        <div class="r-main"><div class="r-title">${f.callsign} · ${f.aircraftType}</div>
        <div class="r-sub">${f.airline}${f.diversion ? ' · DIVERSION' : ''}</div></div>
        <div class="r-side">ETA ${fmtTime(f.arrivalTime)}<br/>STD ${fmtTime(f.departureTime)}</div>
      </div>`).join('');
    return `<div class="section-h">Active (${g.aircraft.length})</div>${active || '<p class="muted">No aircraft on the field.</p>'}
      <div class="section-h">Upcoming arrivals</div>${upcoming || '<p class="muted">No more scheduled arrivals.</p>'}`;
  }

  _vehiclesTab() {
    const g = this.game;
    return g.vehicles.map((v) => {
      const taskTxt = v.assignedTask ? `${v.assignedTask.name} → ${v.assignedTask.aircraft.callsign}` : '—';
      return `<div class="row-item ${g.selected === v ? 'selected' : ''}" data-act="select-veh" data-id="${v.id}">
        <div class="r-main"><div class="r-title">${v.name}</div><div class="r-sub">${taskTxt}</div></div>
        <div class="r-side">${this._statusChip(v.status)}</div>
      </div>`;
    }).join('') || '<p class="muted">No vehicles owned.</p>';
  }

  _gatesTab() {
    const g = this.game;
    const elapsed = Math.max(1, g.gameTime - g.scenario.dayStart);
    return g.map.gates.map((gate) => {
      const util = Math.round((gate.utilMinutes / elapsed) * 100);
      const occ = gate.occupied ? `Occupied · ${gate.assignedAircraft?.callsign ?? ''}`
        : (gate.assignedAircraft ? `Reserved · ${gate.assignedAircraft.callsign}` : 'Open');
      return `<div class="row-item ${g.selected === gate ? 'selected' : ''}" data-act="select-gate" data-id="${gate.id}">
        <div class="r-main"><div class="r-title">Gate ${gate.id} (${gate.size})</div><div class="r-sub">${occ}</div></div>
        <div class="r-side">util ${util}%</div>
      </div>`;
    }).join('');
  }

  _kpiTab() {
    const g = this.game;
    const k = g.kpi.live();
    const cell = (kk, vv, frac = null) => `<div class="kpi-cell"><div class="k">${kk}</div><div class="v">${vv}</div>${frac != null ? `<div class="bar"><div style="width:${Math.round(clamp(frac, 0, 1) * 100)}%"></div></div>` : ''}</div>`;
    const bn = g.bottlenecks();
    const staff = Object.keys(STAFF_LABELS).map((key) => `<div class="kv"><span class="k">${STAFF_LABELS[key]}</span><span>${g.staff.statusLine(key)}</span></div>`).join('');
    const airlines = Object.values(g.airlines.state).filter((a) => a.flightsPerDay > 0).map((a) => `
      <div class="kv"><span class="k">${a.name} (${a.handled}/${a.flightsPerDay})</span><span>${Math.round(a.satisfaction)}%</span></div>
      <div class="bar"><div style="width:${Math.round(a.satisfaction)}%; background:${a.satisfaction > 55 ? 'var(--good)' : a.satisfaction > 30 ? 'var(--warn)' : 'var(--bad)'}"></div></div>`).join('');
    return `<div class="kpi-grid">
        ${cell('On-time %', `${Math.round(k.onTimePerformance * 100)}%`, k.onTimePerformance)}
        ${cell('Avg delay', `${k.averageDelay.toFixed(1)}m`)}
        ${cell('Avg turnaround', `${Math.round(k.averageTurnaround)}m`)}
        ${cell('Gate utilization', `${Math.round(k.gateUtilization * 100)}%`, k.gateUtilization)}
        ${cell('Vehicle utilization', `${Math.round(k.vehicleUtilization * 100)}%`, k.vehicleUtilization)}
        ${cell('Profit', fmtMoney(k.totalProfit))}
        ${cell('Reputation', Math.round(k.reputation), k.reputation / 100)}
        ${cell('Flights handled', `${k.flightsHandled}/${g.scenario.requiredFlights}`)}
        ${cell('Cancelled', k.cancelledFlights)}
        ${cell('Emergencies', k.emergenciesHandled)}
      </div>
      <div class="section-h">Bottlenecks</div>
      ${bn.length ? bn.map((b) => `<div class="row-item"><div class="r-sub">⚠ ${b}</div></div>`).join('') : '<p class="muted">No bottlenecks detected.</p>'}
      <div class="section-h">Staff</div>${staff}
      <div class="section-h">Airline satisfaction</div>${airlines}`;
  }

  // --------------------------------------------------------------- right panel

  _renderRight() {
    const g = this.game;
    const el = $('#right-content');
    const sel = g.selected;
    if (!sel) {
      el.innerHTML = '<p class="muted">Select an aircraft, vehicle or gate — click in the world or in the lists.</p>';
      return;
    }
    if (sel.callsign) el.innerHTML = this._aircraftPanel(sel);
    else if (sel.def && sel.assignTask) el.innerHTML = this._vehiclePanel(sel);
    else if (sel.plateMat) el.innerHTML = this._gatePanel(sel);
  }

  _aircraftPanel(ac) {
    const g = this.game;
    const delay = Math.round(ac.currentDelay());
    const head = `
      <div class="section-h">Aircraft</div>
      <div class="kv"><span class="k">Callsign</span><span><b>${ac.callsign}</b></span></div>
      <div class="kv"><span class="k">Type</span><span>${ac.type.name} (${ac.size})</span></div>
      <div class="kv"><span class="k">Airline</span><span>${ac.airline}</span></div>
      <div class="kv"><span class="k">Status</span><span>${this._statusChip(ac.status)}${ac.isDelayed && !ac.cancelled ? this._statusChip(AC_STATUS.DELAYED) : ''}</span></div>
      <div class="kv"><span class="k">Gate</span><span>${ac.gate ? ac.gate.id : (ac.lastGateId ? `was ${ac.lastGateId}` : '—')}</span></div>
      <div class="kv"><span class="k">Arrived / STD</span><span>${fmtTime(ac.arrivalTime)} / ${fmtTime(ac.scheduledDepartureTime)}</span></div>
      <div class="kv"><span class="k">Delay</span><span>${delay > 0 ? `${delay} min (-${fmtMoney(delay * GAME.PENALTY_PER_MINUTE)})` : 'on time'}</span></div>
      <div class="kv"><span class="k">Pax / Cargo / Fuel</span><span>${ac.passengers} / ${ac.cargoAmount}t / ${ac.fuelRequired}</span></div>
      <div class="kv"><span class="k">Base revenue</span><span>${fmtMoney(ac.type.baseRevenue)}</span></div>
      ${ac.revenue ? `<div class="kv"><span class="k">Earned</span><span>${fmtMoney(ac.revenue)}</span></div>` : ''}
      ${ac.emergencyNote ? `<div class="kv"><span class="k">Emergency</span><span>🚨 ${ac.emergencyNote}</span></div>` : ''}
      <div class="task-actions"><button class="btn tiny" data-act="follow">🎥 Follow</button></div>`;

    let gateSec = '';
    if (!ac.gate && !ac.cancelled && !ac.departed && (ac.status === AC_STATUS.WAITING || ac.status === AC_STATUS.INBOUND)) {
      const options = g.map.gates.filter((gt) => gt.canAccept(ac.size));
      gateSec = `<div class="section-h">Gate assignment</div>
        <div class="task-actions">
          <button class="btn tiny" data-act="auto-gate">⚡ Best gate</button>
          ${options.map((gt) => `<button class="btn tiny" data-act="assign-gate" data-gate="${gt.id}">→ ${gt.id} (${gt.size})</button>`).join('')}
        </div>
        ${options.length ? '' : '<p class="muted">No free compatible gate right now — one will need to open up.</p>'}`;
    }

    let taskSec = '';
    if (ac.tasks.length) {
      taskSec = `<div class="section-h">Turnaround tasks</div>` + ac.tasks.map((t) => this._taskRow(t)).join('');
    }
    return head + gateSec + taskSec;
  }

  _taskRow(t) {
    const g = this.game;
    const unmet = t.dependencies.filter((d) => d.status !== TASK_STATUS.COMPLETE).map((d) => d.name);
    const cls = t.status === TASK_STATUS.COMPLETE ? 'done'
      : t.status === TASK_STATUS.IN_PROGRESS ? 'active'
        : (!t.depsMet() || t.status === TASK_STATUS.WAITING) ? 'blocked' : '';
    let sub = '';
    if (t.status === TASK_STATUS.COMPLETE) sub = 'Complete';
    else if (t.status === TASK_STATUS.FAILED) sub = 'Failed';
    else if (unmet.length) sub = `Waiting on: ${unmet.join(', ')}`;
    else if (t.status === TASK_STATUS.WAITING) sub = 'Waiting for staff availability';
    else if (t.assignedVehicle) sub = `${t.assignedVehicle.name} — ${t.assignedVehicle.status}`;
    else if (t.requiredVehicleType) sub = `Needs ${VEHICLE_TYPES[t.requiredVehicleType].name}`;
    else sub = 'Staff task — starts automatically';
    const staffReq = Object.entries(t.requiredStaff).map(([k, n]) => `${n} ${STAFF_LABELS[k]}`).join(', ');

    let actions = '';
    if (t.needsVehicleAssignment()) {
      const idle = g.vehicles.filter((v) => v.type === t.requiredVehicleType && v.status === VEH_STATUS.IDLE);
      actions = `<div class="task-actions">
        <button class="btn tiny" data-act="auto-task" data-task="${t.id}">⚡ Auto</button>
        ${idle.slice(0, 4).map((v) => `<button class="btn tiny" data-act="assign-veh" data-task="${t.id}" data-veh="${v.id}">${v.name}</button>`).join('')}
        ${idle.length === 0 ? '<span class="muted">no idle vehicle</span>' : ''}
      </div>`;
    }
    return `<div class="task-row ${cls}">
      <div class="task-head"><b>${t.icon} ${t.name}</b><span class="muted">${Math.ceil(t.remainingTime)}m</span></div>
      <div class="task-sub">${this._statusChip(t.status)} ${sub}${staffReq ? ` · needs ${staffReq}` : ''}</div>
      <div class="progress"><div style="width:${Math.round(t.progress * 100)}%"></div></div>
      ${actions}</div>`;
  }

  _vehiclePanel(v) {
    const t = v.assignedTask;
    return `<div class="section-h">Vehicle</div>
      <div class="kv"><span class="k">Name</span><span><b>${v.name}</b></span></div>
      <div class="kv"><span class="k">Status</span><span>${this._statusChip(v.status)}</span></div>
      <div class="kv"><span class="k">Task</span><span>${t ? `${t.name} → ${t.aircraft.callsign}` : '—'}</span></div>
      <div class="kv"><span class="k">Home depot</span><span>${v.homeDepot}</span></div>
      <div class="kv"><span class="k">Speed</span><span>${Math.round(v.speed * this.game.vehicleSpeedMod)} u/min</span></div>
      <div class="kv"><span class="k">Reliability</span><span>${Math.round(v.reliability * 100)}%</span></div>
      ${v.status === VEH_STATUS.BROKEN ? `<div class="kv"><span class="k">Repair in</span><span>${Math.ceil(v.repairTimer)} min</span></div>` : ''}
      <div class="task-actions"><button class="btn tiny" data-act="follow">🎥 Follow</button></div>`;
  }

  _gatePanel(gate) {
    const g = this.game;
    const elapsed = Math.max(1, g.gameTime - g.scenario.dayStart);
    const util = Math.round((gate.utilMinutes / elapsed) * 100);
    const occ = gate.assignedAircraft;
    const waiting = g.aircraft.filter((a) => a.status === AC_STATUS.WAITING && !a.gate && gate.canAccept(a.size));
    const upCost = UPGRADES.find((u) => u.id === 'gate_upsize').cost;
    return `<div class="section-h">Gate ${gate.id}</div>
      <div class="kv"><span class="k">Size</span><span>${gate.size}</span></div>
      <div class="kv"><span class="k">Status</span><span>${this._statusChip(gate.occupied ? 'Occupied' : 'Open')}</span></div>
      <div class="kv"><span class="k">Aircraft</span><span>${occ ? `${occ.callsign} (${occ.status})` : '—'}</span></div>
      <div class="kv"><span class="k">Jet bridge</span><span>${gate.jetBridge ? 'Yes' : 'No'}</span></div>
      <div class="kv"><span class="k">Accepts</span><span>${gate.compatibleAircraftSizes.join(', ')}</span></div>
      <div class="kv"><span class="k">Utilization</span><span>${util}%</span></div>
      ${gate.size !== 'Large' && gate.size !== 'Cargo'
        ? `<div class="task-actions"><button class="btn tiny" data-act="upgrade-gate">⬆ Upgrade size (${fmtMoney(upCost)})</button></div>` : ''}
      ${waiting.length ? `<div class="section-h">Waiting aircraft — assign here</div>
        <div class="task-actions">${waiting.map((a) => `<button class="btn tiny" data-act="assign-ac-gate" data-gate="${gate.id}" data-id="${a.id}">→ ${a.callsign}</button>`).join('')}</div>` : ''}`;
  }

  // --------------------------------------------------------------- upgrades

  _renderUpgrades() {
    const g = this.game;
    const cats = ['Infrastructure', 'Vehicles', 'Staff', 'Technology'];
    $('#upgrade-list').innerHTML = cats.map((cat) => {
      const rows = UPGRADES.filter((u) => u.cat === cat).map((u) => {
        const lvl = g.upgrades.level(u.id);
        const chk = g.upgrades.canBuy(u);
        const lvlTxt = u.max > 1 && u.max < 99 ? `<span class="u-lvl">Lv ${lvl}/${u.max}</span>`
          : (lvl && u.max === 1 ? '<span class="u-lvl">OWNED</span>' : (lvl ? `<span class="u-lvl">×${lvl}</span>` : ''));
        return `<div class="up-row">
          <div><span class="u-name">${u.name}</span>${lvlTxt}<div class="u-desc">${u.desc}</div></div>
          <button class="btn tiny" data-act="buy" data-up="${u.id}" ${chk.ok ? '' : 'disabled'} title="${chk.why}">${fmtMoney(u.cost)}</button>
        </div>`;
      }).join('');
      return `<div class="up-cat">${cat}</div>${rows}`;
    }).join('');
  }
}
