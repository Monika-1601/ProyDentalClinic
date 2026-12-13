// SPA sin framework. Todo dato se pinta con textContent para evitar XSS.
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
let session = JSON.parse(sessionStorage.getItem('session') || 'null');
let selected = null;
let comparing = null;
const keys = new Map();

/** Clave de idempotencia: se conserva mientras la operación no reciba respuesta. */
const keyFor = (name) => keys.get(name) ?? keys.set(name, crypto.randomUUID()).get(name);

function show(text, kind = 'error', code = '') {
  const box = $('#alert');
  box.hidden = !text;
  box.className = kind;
  box.dataset.code = code;
  box.textContent = code ? `${code}: ${text}` : text;
}

async function api(method, path, body) {
  const response = await fetch(path, {
    method,
    headers: { 'content-type': 'application/json', ...(session && { authorization: `Bearer ${session.token}` }) },
    body: body && JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok || data.code) show(data.message, response.status === 202 ? 'warn' : 'error', data.code);
  // La sesión expirada vuelve al login sin vaciar los formularios (RNF-12).
  if (data.code === 'AUTH-03') { $('#login-form').hidden = false; $('#app').hidden = true; }
  return { ok: response.ok, status: response.status, data };
}

const values = (form) => Object.fromEntries(
  [...form.elements].filter((e) => e.name).map((e) => [e.name, e.type === 'checkbox' ? e.checked : e.value]));

/** El botón queda desactivado desde el primer clic (RNF-09). */
function onSubmit(selector, handler) {
  $(selector).addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = event.submitter ?? event.target.querySelector('button');
    if (button.disabled) return;
    button.disabled = true;
    show('');
    try { await handler(values(event.target), event.target, button); }
    finally { button.disabled = false; }
  });
}

function cell(row, text) {
  const td = document.createElement('td');
  td.textContent = text ?? '';
  row.append(td);
  return td;
}
function action(td, label, handler) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.addEventListener('click', handler);
  td.append(button);
}
function options(className, items, placeholder) {
  for (const select of $$(`select.${className}`)) {
    const current = select.value;
    select.replaceChildren(...[...(placeholder ? [['', placeholder]] : []), ...items].map(([value, text]) => new Option(text, value)));
    if (current) select.value = current;
  }
}
const items = (selector, list) => $(selector).replaceChildren(...list.map((text) => Object.assign(document.createElement('li'), { textContent: text })));

async function loadCatalog() {
  const { ok, data } = await api('GET', '/api/catalog');
  if (!ok) return;
  options('doc-types', ['DNI', 'Carnet de Extranjería', 'Pasaporte'].map((v) => [v, v]), 'Seleccione');
  options('dentists', data.dentists.map((d) => [d.id, d.name]));
  options('rooms', data.rooms.map((r) => [r.id, r.name]));
  options('entities', data.entities.map((v) => [v, v]), 'Seleccione');
  options('reasons', [...data.reasons, 'Duplicidad'].map((v) => [v, v]), 'Seleccione');
  items('#entity-list', data.entities);
}

async function refreshAgenda() {
  const { ok, data } = await api('GET', '/api/appointments');
  if (!ok) return;
  $('#appointments').replaceChildren(...data.map((a) => {
    const row = document.createElement('tr');
    row.dataset.id = a.id;
    for (const text of [a.code, a.patient, a.start, a.dentist, a.room, a.overdue ? `${a.status} · Plazo vencido` : a.status]) cell(row, text);
    action(cell(row), 'Ver', () => openDetail(a.id));
    return row;
  }));
  const inbox = await api('GET', '/api/inbox');
  if (inbox.ok) items('#inbox', inbox.data.map((n) => n.message));
}

async function openDetail(id) {
  const { ok, data: a } = await api('GET', `/api/appointments/${id}`);
  if (!ok) return;
  selected = a;
  $('#detail').hidden = false;
  $('#detail-title').textContent = `Cita ${a.code} · ${a.patient}`;
  $('#detail-status').textContent = a.status;
  $('#detail-overdue').textContent = a.overdue ? 'Plazo vencido' : '';
  $('#detail-info').textContent = `${a.start} · ${a.dentist} · ${a.room}${a.payment ? ` · ${a.payment.entity} ${a.payment.operation} · S/ ${a.payment.amount}${a.payment.annulled ? ' (Anulado)' : ''}` : ''}`;
  $('#detail-marks').textContent = a.status === 'Cancelada' ? [a.reason, a.reasonDetail, a.released, a.refund].filter(Boolean).join(' · ') : '';
  const channels = Object.entries(a.channels).map(([c, s]) => `${c === 'email' ? 'Correo' : 'WhatsApp'}: ${s}`);
  $('#detail-channels').textContent = channels.length ? `${channels.join(' · ')} · Reenvíos: ${a.resends}` : '';
  $('#detail-observation').textContent = a.observation ? `Observación: ${a.observation}` : '';
  $('#payment-form').hidden = a.status !== 'Programada';
  $('#cancel-form').hidden = a.status === 'Cancelada';
  $('#resend').hidden = a.status !== 'Confirmada';
  $('#notice').hidden = !a.overdue;
}

async function reopen(result) {
  if (!result.ok) return;
  await refreshAgenda();
  await openDetail(selected.id);
}

async function refreshPending() {
  const { ok, data } = await api('GET', '/api/supervisor/duplicates');
  if (!ok) return;
  $('#pending').replaceChildren(...data.map((a) => {
    const row = document.createElement('tr');
    row.dataset.id = a.id;
    for (const text of [a.code, a.patient, `${a.payment.entity} ${a.payment.operation}`, a.indicator]) cell(row, text);
    action(cell(row), 'Revisar', () => openCompare(a.id));
    return row;
  }));
}

async function openCompare(id) {
  const { ok, data } = await api('GET', `/api/supervisor/duplicates/${id}`);
  if (!ok) return;
  comparing = id;
  $('#compare').hidden = false;
  const fields = [
    ['Paciente', (a) => a.patient], ['Tipo y N° de documento', (a) => `${a.docType} ${a.docNumber}`], ['Fecha y hora', (a) => a.start],
    ['Odontólogo', (a) => a.dentist], ['Monto', (a) => (a.payment ? `S/ ${a.payment.amount}` : '')],
    ['Usuario', (a) => a.createdBy], ['Fecha de registro', (a) => a.createdAt],
  ];
  $('#compare-rows').replaceChildren(...fields.map(([label, read]) => {
    const row = document.createElement('tr');
    for (const text of [label, read(data.original), read(data.duplicate)]) cell(row, text);
    return row;
  }));
}

function reportQuery() {
  const { type, ...query } = values($('#report-form'));
  return { type, query: new URLSearchParams(Object.entries(query).filter(([, v]) => v)) };
}

async function start() {
  $('#login-form').hidden = true;
  $('#app').hidden = false;
  $('#nav').hidden = false;
  $('#who').textContent = `${session.username} (${session.role})`;
  await loadCatalog();
  await refreshAgenda();
}

onSubmit('#login-form', async (data, form) => {
  const result = await api('POST', '/api/login', data);
  if (!result.ok) return;
  session = result.data;
  sessionStorage.setItem('session', JSON.stringify(session));
  form.reset();
  await start();
});

onSubmit('#patient-form', async (data, form) => {
  const { ok, data: saved } = await api('POST', '/api/patients', data);
  if (!ok) return;
  show(`Ficha guardada: ${saved.code} · ${saved.firstName} ${saved.lastName}`, 'ok');
  form.reset();
});

onSubmit('#search-form', async (data) => {
  const { ok, data: p } = await api('GET', `/api/patients/search?${new URLSearchParams(data)}`);
  $('#search-result').textContent = ok
    ? `${p.firstName} ${p.lastName}\n${p.phoneCode} ${p.phone} · ${p.altCode} ${p.alt}\n${p.email}` : '';
});

onSubmit('#appointment-form', async (data) => {
  const result = await api('POST', '/api/appointments', { ...data, idempotency_key: keyFor('appointment') });
  keys.delete('appointment');
  if (!result.ok) return;
  show(`Cita ${result.data.code} programada`, 'ok');
  await refreshAgenda();
});

onSubmit('#payment-form', async (data, form) => {
  const name = `payment-${selected.id}`;
  const result = await api('POST', `/api/appointments/${selected.id}/confirm`, { ...data, idempotency_key: keyFor(name) });
  keys.delete(name);
  if (!result.ok) return;
  if (result.status === 200) show('Cita confirmada', 'ok');
  form.reset();
  await reopen(result);
});

onSubmit('#cancel-form', async (data, form) => {
  const result = await api('POST', `/api/appointments/${selected.id}/cancel`, data);
  if (!result.ok) return;
  show(`Cita cancelada · ${result.data.appointment.released} · ${result.data.appointment.refund}`, 'ok');
  form.reset();
  toggleCancelFields();
  await reopen(result);
});

onSubmit('#resolve-form', async (data, form, button) => {
  const result = await api('POST', `/api/supervisor/duplicates/${comparing}/${button.value}`, data);
  if (!result.ok) return;
  show(`Solicitud resuelta: cita ${result.data.appointment.status}`, 'ok');
  form.reset();
  $('#compare').hidden = true;
  await refreshPending();
});

onSubmit('#report-form', async () => {
  const { type, query } = reportQuery();
  const { ok, data } = await api('GET', `/api/reports/${type}?${query}`);
  if (!ok) return;
  $('#report-head').replaceChildren(...data.columns.map((c) => Object.assign(document.createElement('th'), { textContent: c })));
  $('#report-rows').replaceChildren(...data.rows.slice(0, 500).map((values) => {
    const row = document.createElement('tr');
    for (const text of values) cell(row, text);
    return row;
  }));
  items('#report-totals', [...data.totals.map(([label, v]) => `${label}: ${v}`), ...(data.rows.length ? [] : ['Sin registros para el período seleccionado'])]);
  items('#report-ranking', (data.ranking ?? []).map(([reason, n]) => `${reason}: ${n}`));
});

onSubmit('#entity-form', async (data, form) => {
  const result = await api('POST', '/api/catalog/entities', data);
  if (!result.ok) return;
  form.reset();
  await loadCatalog();
});

for (const button of $$('[data-export]')) {
  button.addEventListener('click', async () => {
    const { type, query } = reportQuery();
    query.set('format', button.dataset.export);
    button.disabled = true;
    try {
      const response = await fetch(`/api/reports/${type}/export?${query}`, { headers: { authorization: `Bearer ${session.token}` } });
      if (!response.ok) { const e = await response.json(); return show(e.message, 'error', e.code); }
      const link = document.createElement('a');
      link.href = URL.createObjectURL(await response.blob());
      link.download = `${type}.${button.dataset.export}`;
      link.click();
    } finally { button.disabled = false; }
  });
}

async function actOnAppointment(event, path, done) {
  const button = event.currentTarget;
  if (button.disabled) return;
  button.disabled = true;
  const name = `${path}-${selected.id}`;
  const result = await api('POST', `/api/appointments/${selected.id}/${path}`, { idempotency_key: keyFor(name) });
  keys.delete(name);
  button.disabled = false;
  if (result.ok) { show(done, 'ok'); await reopen(result); }
}
$('#resend').addEventListener('click', (e) => actOnAppointment(e, 'resend', 'Comprobante reenviado'));
$('#notice').addEventListener('click', (e) => actOnAppointment(e, 'notice', 'Aviso enviado'));

function toggleCancelFields() {
  const reason = $('#cancel-form').elements.reason.value;
  $('#detail-field').hidden = reason !== 'Otro';
  $('#reschedule-fields').hidden = reason !== 'Reprogramación de Cita';
}
$('#cancel-form').elements.reason.addEventListener('change', toggleCancelFields);

// Ayuda de formato en el cliente; el servidor siempre revalida (RNF-10).
$('#patient-form').addEventListener('input', () => {
  const p = values($('#patient-form'));
  $('#patient-hint').textContent = p.docType === 'DNI' && p.docNumber && !/^\d{8}$/.test(p.docNumber) ? 'El DNI tiene 8 dígitos.' : '';
});

for (const button of $$('[data-view]')) {
  button.addEventListener('click', async () => {
    show('');
    for (const section of $$('main > section')) section.hidden = section.id !== `view-${button.dataset.view}`;
    if (button.dataset.view === 'agenda') await refreshAgenda();
    if (button.dataset.view === 'supervisor') await refreshPending();
  });
}
$('#logout').addEventListener('click', () => { sessionStorage.clear(); location.reload(); });

if (session) start();
