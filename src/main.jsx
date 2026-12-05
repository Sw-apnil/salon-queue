import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { supabase } from './lib/supabase';

const initialBarbers = [
  { id: 'ravi', name: 'Ravi', status: 'Available', current: 'Vikram', queue: 5, eta: 130 },
  { id: 'amit', name: 'Amit', status: 'Available', current: 'Karan', queue: 2, eta: 25 },
  { id: 'any', name: 'Any', status: 'Available', current: 'Neeraj', queue: 2, eta: 25 },
];

const DEVELOPMENT_OTP = '123456';

const formatIndianDateTime = (value) => new Date(value).toLocaleString('en-IN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
  timeZone: 'Asia/Kolkata',
});
const indianDateKey = (value) => new Date(value).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

const normalizePhoneForComparison = (value) => {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  return digits;
};

function Mark({ type = 'check' }) {
  return <span className={`mark mark-${type}`} aria-hidden="true">{type === 'check' ? '✓' : type === 'arrow' ? '↗' : '•'}</span>;
}

function Header({ mode, setMode, authenticated, onSignOut }) {
  return <header className="topbar"><div className="brand"><span className="brand-dot" />Ravi Salon</div><nav className="nav-tabs" aria-label="App views"><button className={mode === 'join' ? 'active' : ''} onClick={() => setMode('join')}>Join</button><button className={mode === 'history' ? 'active' : ''} onClick={() => setMode('history')}>My history</button><button className={mode === 'counter' ? 'active' : ''} onClick={() => setMode('counter')}>Counter</button>{authenticated && mode !== 'counter' && <button className="logout-tab" onClick={onSignOut}>Log out</button>}</nav></header>;
}

function BarberChoice({ barber, selected, onSelect }) {
  const eta = barber.eta_minutes ?? barber.eta ?? 0;
  const etaText = eta >= 60 ? `${Math.floor(eta / 60)}h ${eta % 60}m` : `${eta}m`;
  return <button className={`choice ${selected ? 'selected' : ''}`} onClick={onSelect} type="button"><span className="radio" /> <strong>{barber.name}</strong><span className="choice-wait">~{etaText}</span></button>;
}

function InfoButton({ label, open, onClick }) {
  return <button className="help-button" type="button" aria-label={label} aria-expanded={open} onClick={onClick}>!</button>;
}

function JoinView({ onJoined, customerAuth }) {
  const [barber, setBarber] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [barbers, setBarbers] = useState([]);
  const [services, setServices] = useState([]);
  const [loadState, setLoadState] = useState('loading');
  const [error, setError] = useState('');
  useEffect(() => {
    let mounted = true;
    const loadOptions = async () => {
      const [{ data: queueOptions, error: queueError }, { data: serviceOptions, error: serviceError }] = await Promise.all([
        supabase.rpc('get_public_queue_options'),
        supabase.from('services').select('id, name, minutes, price').eq('is_active', true).order('name'),
      ]);
      if (!mounted) return;
      if (queueError || serviceError) {
        setLoadState('error');
        setError('We could not load today’s queue. Please try again.');
        return;
      }
      const normalizedBarbers = (queueOptions || []).map((item) => ({ ...item, id: item.barber_id }));
      const fastestEta = normalizedBarbers.length ? Math.min(...normalizedBarbers.map((item) => item.eta_minutes || 0)) : 0;
      setBarbers([...normalizedBarbers, { id: 'any', name: 'Any', eta_minutes: fastestEta, status: 'available' }]);
      setServices(serviceOptions || []);
      setBarber(normalizedBarbers[0]?.id || 'any');
      setServiceId(serviceOptions?.[0]?.id || '');
      setLoadState('ready');
    };
    loadOptions();
    return () => { mounted = false; };
  }, []);
  const canJoin = loadState === 'ready' && customerAuth?.full_name?.trim().length > 1 && customerAuth?.phone?.replace(/\D/g, '').length >= 10;
  const submit = async (e) => {
    e.preventDefault();
    if (!canJoin) return setError('Your account details are not available. Please log out and log in again.');
    setError('');
    const { data, error: joinError } = await supabase.rpc('create_queue_entry_with_pin', {
      p_name: customerAuth.full_name,
      p_phone: customerAuth.phone,
      p_barber_id: barber === 'any' ? null : barber,
      p_service_id: serviceId,
    });
    if (joinError) {
      setError(joinError.message.includes('active queue entry') ? 'This phone number already has an active queue. Open My history to continue.' : joinError.message);
      return;
    }
    const entry = Array.isArray(data) ? data[0] : data;
    const selectedService = services.find((item) => item.id === serviceId);
    const selectedBarber = barbers.find((item) => item.id === entry.barber_id);
    onJoined({ ...entry, serviceName: selectedService?.name || 'Service', barberName: selectedBarber?.name || 'Assigned barber' });
  };
  return <main className="customer-shell"><section className="intro"><p className="eyebrow">WELCOME TO RAVI SALON</p><h1>Join the queue</h1><p className="lede">Choose a barber and service. We’ll use your account details for this visit.</p></section><form className="join-card" onSubmit={submit}><div className="account-details"><span>Joining as</span><strong>{customerAuth?.full_name || 'Your account name'}</strong><small>{customerAuth?.phone || 'Your verified phone number'}</small></div><fieldset><legend>Choose barber</legend>{loadState === 'loading' ? <p className="loading-copy">Checking today’s queue…</p> : <div className="choices">{barbers.map((b) => <BarberChoice key={b.id} barber={b} selected={barber === b.id} onSelect={() => setBarber(b.id)} />)}</div>}</fieldset><label>Service<select value={serviceId} onChange={(e) => setServiceId(e.target.value)} disabled={loadState !== 'ready'}>{services.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.minutes} min</option>)}</select></label>{error && <p className="error">{error}</p>}<button className="primary full" type="submit" disabled={!canJoin}>Get my token <span>→</span></button><p className="privacy">Your saved name and phone number will be used for this queue entry.</p></form></main>;
}

function StatusView({ entry, onAction }) {
  const [openInfo, setOpenInfo] = useState('');
  const [queueStats, setQueueStats] = useState({ position: null, estimatedWait: null, status: entry.status || 'waiting' });
  const [turnNotice, setTurnNotice] = useState(false);
  const [browserNotifications, setBrowserNotifications] = useState(() => typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted');
  const [barberOptions, setBarberOptions] = useState([]);
  const [editingBarber, setEditingBarber] = useState(false);
  const [selectedBarber, setSelectedBarber] = useState(entry.barber_id || 'any');
  const previousStatus = useRef(entry.status || 'waiting');
  const toggleInfo = (name) => setOpenInfo((current) => current === name ? '' : name);
  const enableBrowserNotifications = async () => {
    if (!('Notification' in window)) return;
    const permission = await Notification.requestPermission();
    setBrowserNotifications(permission === 'granted');
  };
  useEffect(() => {
    let mounted = true;
    const loadQueueStats = async () => {
      const { data, error } = await supabase.rpc('get_queue_position', { p_access_secret: entry.access_secret });
      if (!mounted || error) return;
      const stats = Array.isArray(data) ? data[0] : data;
      if (stats) {
        const nextStatus = stats.entry_status || 'waiting';
        const becameInService = nextStatus === 'in_service' && previousStatus.current !== 'in_service';
        setQueueStats({ position: stats.queue_position, estimatedWait: stats.estimated_wait_minutes, status: nextStatus });
        if (becameInService) {
          setTurnNotice(true);
        }
        previousStatus.current = nextStatus;
      }
    };
    loadQueueStats();
    window.addEventListener('queue-stats-refresh', loadQueueStats);
    const timer = window.setInterval(loadQueueStats, 15000);
    return () => { mounted = false; window.clearInterval(timer); window.removeEventListener('queue-stats-refresh', loadQueueStats); };
  }, [entry.access_secret]);
  useEffect(() => {
    let mounted = true;
    const loadBarberOptions = async () => {
      const { data, error } = await supabase.rpc('get_public_queue_options');
      if (!mounted || error) return;
      setBarberOptions((data || []).filter((barber) => barber.status === 'available'));
    };
    loadBarberOptions();
    const timer = window.setInterval(loadBarberOptions, 15000);
    return () => { mounted = false; window.clearInterval(timer); };
  }, []);
  useEffect(() => {
    if (queueStats.status !== 'in_service' || !browserNotifications || !('Notification' in window)) return undefined;
    const sendTurnNotification = () => new Notification('Reach Ravi Salon — you’re next in turn', { body: 'Please reach the salon now. You’re next in turn.' });
    sendTurnNotification();
    const interval = window.setInterval(sendTurnNotification, 5 * 60 * 1000);
    return () => window.clearInterval(interval);
  }, [queueStats.status, browserNotifications]);
  const waitText = queueStats.estimatedWait === null ? 'Calculating' : queueStats.estimatedWait === 0 ? 'Ready now' : `~${queueStats.estimatedWait} min`;
  return <main className="customer-shell status-shell">
    {turnNotice && <div className="turn-notice" role="status"><strong>It’s your turn!</strong><span>Please go to the counter now.</span><button type="button" onClick={() => setTurnNotice(false)}>Dismiss</button></div>}
    <section className="status-banner"><Mark /><div><strong>You’re in the queue</strong><p>We’ll keep your spot updated here in real time.</p></div></section>
    <div className="token-block"><span>Token</span><strong>{entry.token}</strong></div>
    <div className="status-stats"><div className="stat-with-help"><div><span>Your position</span><strong>{queueStats.position ?? '—'}</strong></div><InfoButton label="What does your position mean?" open={openInfo === 'position'} onClick={() => toggleInfo('position')} />{openInfo === 'position' && <p className="action-help">The number of customers ahead of you for this barber and service.</p>}</div><div className="stat-with-help"><div><span>Estimated wait</span><strong>{waitText}</strong></div><InfoButton label="What does estimated wait mean?" open={openInfo === 'wait'} onClick={() => toggleInfo('wait')} />{openInfo === 'wait' && <p className="action-help">An approximate wait based on the customers ahead and their service times. It can change as the queue moves.</p>}</div></div>
    <dl className="details"><div><dt>Barber</dt><dd>{entry.barberName}</dd></div><div><dt>Service</dt><dd>{entry.serviceName}</dd></div><div><dt>Your name</dt><dd>{entry.name}</dd></div><div><dt>Phone</dt><dd>{entry.phone}</dd></div></dl>
    {['waiting', 'heads_up_sent', 'confirm_asked', 'confirmed'].includes(queueStats.status) && <div className="barber-edit"><button className="secondary" type="button" onClick={() => { setSelectedBarber(entry.barber_id || 'any'); setEditingBarber((current) => !current); }}>{editingBarber ? 'Cancel' : 'Edit barber'}</button>{editingBarber && <div className="barber-edit-form"><label>Available barber<select value={selectedBarber} onChange={(event) => setSelectedBarber(event.target.value)}><option value="any">Any available barber</option>{entry.barber_id && !barberOptions.some((barber) => barber.barber_id === entry.barber_id) && <option value={entry.barber_id}>{entry.barberName} (current)</option>}{barberOptions.filter((barber) => barber.barber_id !== entry.barber_id).map((barber) => <option key={barber.barber_id} value={barber.barber_id}>{barber.name} · ~{barber.eta_minutes} min</option>)}</select></label><button className="primary" type="button" onClick={() => { onAction('changeBarber', selectedBarber === 'any' ? null : selectedBarber); setEditingBarber(false); }}>Change barber</button></div>}</div>}
    {entry.login_pin ? <div className="pin-card"><span>Your private login PIN</span><strong>{entry.login_pin}</strong><small>Save this PIN to view your queue history later. Do not share it.</small></div> : <p className="pin-hint">Use your existing private PIN to view your visit history.</p>}
    <p className="updated"><span className="live-dot" /> Position updates automatically</p>
    {!browserNotifications && <button className="notification-permission" type="button" onClick={enableBrowserNotifications}>{'Notification' in window ? 'Enable browser notifications' : 'Browser notifications are not supported'}</button>}
    <div className="stacked-actions"><div className="action-with-help"><button className="primary full" onClick={() => onAction('way')}>I’m on my way</button><InfoButton label="What does I'm on my way mean?" open={openInfo === 'way'} onClick={() => toggleInfo('way')} /></div>{openInfo === 'way' && <p className="action-help">Use this when you are coming to the salon soon. It confirms your place so the counter knows to expect you.</p>}<div className="action-with-help"><button className="secondary full" onClick={() => onAction('push')}>Push me back</button><InfoButton label="What does push me back mean?" open={openInfo === 'push'} onClick={() => toggleInfo('push')} /></div>{openInfo === 'push' && <p className="action-help">Use this if you need more time. The counter can move your turn later instead of marking you absent.</p>}<div className="action-with-help"><button className="secondary full" onClick={() => onAction('leave')}>Leave queue</button><InfoButton label="What does leave queue mean?" open={openInfo === 'leave'} onClick={() => toggleInfo('leave')} /></div>{openInfo === 'leave' && <p className="action-help">Cancels this queue entry and frees your phone number to join again.</p>}</div>
  </main>;
}

function CounterRow({ barber, onAction }) {
  const isInService = barber.currentStatus === 'in_service';
  return <article className={`counter-row ${barber.status !== 'available' ? 'muted-row' : ''}`}><div className="barber-identity"><h2>{barber.name}</h2><select className={`status-toggle ${barber.status}`} value={barber.status} onChange={(event) => onAction(barber.id, 'status', event.target.value)}><option value="available">Available</option><option value="break">Break</option><option value="off">Unavailable</option></select></div><div className="customer-info"><span>{isInService ? 'In service' : 'Next customer'}</span><strong>{barber.current || 'No one waiting'}</strong><div className="metrics"><div><span>Queue</span><strong>{barber.queue}</strong></div><div><span>ETA</span><strong>~{barber.eta >= 60 ? `${Math.floor(barber.eta / 60)}h ${barber.eta % 60}m` : `${barber.eta}m`}</strong></div></div></div><div className="row-actions"><div><button className={`primary next ${isInService ? 'complete' : ''}`} onClick={() => onAction(barber.id, isInService ? 'complete' : 'next')}>{isInService ? 'Complete' : 'Next'}</button><button className="secondary skip" onClick={() => onAction(barber.id, 'skip', barber.nextEntryId)}>Skip</button></div><button className="secondary walkin" onClick={() => onAction(barber.id, 'walkin')}>＋ Add walk-in</button></div><details className="queue-details"><summary>View full queue <span>{barber.entries.length} active</span></summary><div className="queue-table">{barber.entries.length ? barber.entries.map((entry, index) => <div className={`queue-entry ${entry.status === 'in_service' ? 'current-entry' : ''}`} key={entry.id}><div className="queue-position">{entry.status === 'in_service' ? 'Now' : index + 1}</div><div className="queue-person"><strong>{entry.name}</strong><span>Token {entry.token} · {entry.serviceName}</span></div><span className={`queue-status status-${entry.status}`}>{entry.status.replaceAll('_', ' ')}</span>{entry.status !== 'in_service' && <button className="queue-move-back" type="button" onClick={() => onAction(barber.id, 'moveBack', entry.id)}>Move back one</button>}</div>) : <p className="queue-empty">No active customers for this barber.</p>}</div></details></article>;
}

function CounterView() {
  const [barbers, setBarbers] = useState([]);
  const [services, setServices] = useState([]);
  const [toast, setToast] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [realtimeStatus, setRealtimeStatus] = useState('CONNECTING');
  const [walkIn, setWalkIn] = useState({ open: false, barberId: '', serviceId: '', name: '', phone: '', submitting: false });
  const [completion, setCompletion] = useState({ open: false, entryId: '', customerName: '', serviceName: '', amount: '', notes: '', submitting: false });
  const [shiftSummary, setShiftSummary] = useState({ open: false, rows: [] });
  const loadDashboard = async () => {
    const [{ data: barberRows, error: barberError }, { data: statusRows, error: statusError }, { data: entries, error: entryError }, { data: services, error: serviceError }] = await Promise.all([
      supabase.from('barbers').select('id, name, is_active').eq('is_active', true).order('name'),
      supabase.from('barber_status').select('barber_id, status'),
      supabase.from('queue_entries').select('id, token, name, phone, barber_id, service_id, status, joined_at, queue_order').in('status', ['waiting', 'heads_up_sent', 'confirm_asked', 'confirmed', 'in_service']),
      supabase.from('services').select('id, name, minutes'),
    ]);
    if (barberError || statusError || entryError || serviceError) { setError('We could not load the live counter queue.'); setLoading(false); return; }
    const activeEntries = entries || [];
    const nextBarbers = (barberRows || []).map((barber) => {
      const barberEntries = activeEntries.filter((entry) => entry.barber_id === barber.id).sort((a, b) => (a.queue_order ?? 0) - (b.queue_order ?? 0) || new Date(a.joined_at) - new Date(b.joined_at));
      const currentEntry = barberEntries.find((entry) => entry.status === 'in_service') || barberEntries[0];
      const queueEntries = barberEntries.filter((entry) => entry.status !== 'in_service');
      const eta = barberEntries.reduce((total, entry) => total + (services?.find((service) => service.id === entry.service_id)?.minutes || 0), 0);
      const status = statusRows?.find((item) => item.barber_id === barber.id)?.status || 'available';
      return { ...barber, status, current: currentEntry?.name || '', currentStatus: currentEntry?.status || '', currentService: services?.find((service) => service.id === currentEntry?.service_id)?.name || 'Service', nextEntryId: currentEntry?.id, queue: queueEntries.length, eta, entries: barberEntries.map((entry) => ({ ...entry, serviceName: services?.find((service) => service.id === entry.service_id)?.name || 'Service' })) };
    });
    setBarbers(nextBarbers);
    setServices(services || []);
    setLoading(false);
  };
  useEffect(() => {
    loadDashboard();
    const channel = supabase.channel('counter-live-queue')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'queue_entries' }, () => loadDashboard())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'barber_status' }, () => loadDashboard())
      .subscribe((status) => setRealtimeStatus(status));
    return () => { supabase.removeChannel(channel); };
  }, []);
  const action = async (id, type, value) => {
    setError('');
    let result;
    if (type === 'next') result = await supabase.rpc('staff_advance_queue', { p_barber_id: id });
    if (type === 'skip') result = value ? await supabase.rpc('staff_skip_queue_entry', { p_entry_id: value }) : { data: false, error: null };
    if (type === 'moveBack') result = await supabase.rpc('staff_push_queue_entry_back_one', { p_entry_id: value });
    if (type === 'status') result = await supabase.rpc('staff_set_barber_status', { p_barber_id: id, p_status: value });
    if (type === 'complete') {
      const selectedBarber = barbers.find((barber) => barber.id === id);
      setCompletion({ open: true, entryId: selectedBarber?.nextEntryId || '', customerName: selectedBarber?.current || '', serviceName: selectedBarber?.currentService || 'Service', amount: '', notes: '', submitting: false });
      return;
    }
    if (type === 'walkin') {
      const selectedBarber = barbers.find((barber) => barber.id === id);
      setWalkIn((current) => ({ ...current, open: true, barberId: selectedBarber?.status === 'available' ? id : '', serviceId: current.serviceId || services[0]?.id || '' }));
      setError('');
      return;
    }
    if (result?.error) { setError(result.error.message); return; }
    if (type === 'moveBack' && result.data !== true) { setToast('That customer is already last.'); window.setTimeout(() => setToast(''), 2200); return; }
    setToast(type === 'next' ? 'Queue advanced.' : type === 'skip' ? 'Customer skipped.' : type === 'moveBack' ? 'Customer moved back one place.' : 'Barber status updated.');
    await loadDashboard();
    window.setTimeout(() => setToast(''), 2200);
  };
  const submitCompletion = async (event) => {
    event.preventDefault();
    const amount = Number(completion.amount);
    if (!Number.isFinite(amount) || amount < 0) { setError('Enter a valid amount received.'); return; }
    setCompletion((current) => ({ ...current, submitting: true }));
    const { error: completeError } = await supabase.rpc('staff_complete_queue_entry', { p_entry_id: completion.entryId, p_amount: amount, p_notes: completion.notes });
    if (completeError) { setError(completeError.message); setCompletion((current) => ({ ...current, submitting: false })); return; }
    setCompletion({ open: false, entryId: '', customerName: '', serviceName: '', amount: '', notes: '', submitting: false });
    setToast('Service completed and next customer called.');
    await loadDashboard();
    window.setTimeout(() => setToast(''), 2600);
  };
  const openShiftSummary = async () => {
    const { data, error: summaryError } = await supabase.rpc('staff_get_today_summary');
    let rows = data || [];
    if (summaryError || !rows.length || rows.some((row) => row.customer_name === undefined)) {
      const { data: completedRows, error: completedError } = await supabase
        .from('queue_entries')
        .select('name, token, completed_amount, completion_notes, completed_at, barber_id, barbers(name)')
        .eq('status', 'done')
        .order('completed_at', { ascending: false });
      if (completedError) { setError(summaryError?.message || completedError.message); return; }
      const today = indianDateKey(new Date());
      rows = (completedRows || []).filter((row) => row.completed_at && indianDateKey(row.completed_at) === today).map((row) => ({
        barber_name: row.barbers?.name || 'Unassigned',
        customer_name: row.name,
        token: row.token,
        amount: row.completed_amount,
        notes: row.completion_notes,
        completed_at: row.completed_at,
      }));
    }
    setShiftSummary({ open: true, rows });
  };
  const closeTodayShift = async () => {
    if (!window.confirm('Close today’s shift and reset unfinished queue entries?')) return;
    const { data, error: closeError } = await supabase.rpc('staff_end_today_shift');
    if (closeError) { setError(closeError.message); return; }
    setShiftSummary({ open: false, rows: [] });
    setToast(`Shift closed. ${data || 0} unfinished queue entries reset.`);
    await loadDashboard();
    window.setTimeout(() => setToast(''), 3000);
  };
  const availableBarbers = barbers.filter((barber) => barber.status === 'available');
  const submitWalkIn = async (event) => {
    event.preventDefault();
    const name = walkIn.name.trim();
    const phoneDigits = walkIn.phone.replace(/\D/g, '');
    if (name.length < 2) return setError('Enter the customer’s name.');
    if (phoneDigits.length < 10) return setError('Enter a valid 10-digit phone number.');
    if (!walkIn.serviceId) return setError('Choose a service.');
    setWalkIn((current) => ({ ...current, submitting: true }));
    setError('');
    const { data, error: createError } = await supabase.rpc('create_queue_entry_with_pin', {
      p_name: name,
      p_phone: walkIn.phone,
      p_barber_id: walkIn.barberId || null,
      p_service_id: walkIn.serviceId,
    });
    if (createError) {
      const message = createError.message || '';
      setError(message.includes('active queue entry') ? 'This phone number is already in the queue.' : message);
      setWalkIn((current) => ({ ...current, submitting: false }));
      return;
    }
    const entry = Array.isArray(data) ? data[0] : data;
    setWalkIn({ open: false, barberId: '', serviceId: '', name: '', phone: '', submitting: false });
    setToast(`Walk-in added · Token ${entry?.token ?? 'created'}${entry?.login_pin ? ` · PIN ${entry.login_pin}` : ''}.`);
    await loadDashboard();
    window.setTimeout(() => setToast(''), 2600);
  };
  const closeWalkIn = () => { setError(''); setWalkIn({ open: false, barberId: '', serviceId: '', name: '', phone: '', submitting: false }); };
  const summaryGroups = Object.values(shiftSummary.rows.reduce((groups, row) => {
    const group = groups[row.barber_name] || { barber_name: row.barber_name, total_amount: 0, customers: [] };
    group.total_amount += Number(row.amount || 0);
    group.customers.push(row);
    groups[row.barber_name] = group;
    return groups;
  }, {}));
  const summaryTotal = shiftSummary.rows.reduce((total, row) => total + Number(row.amount || 0), 0);
  const summaryCount = shiftSummary.rows.length;
  return <main className="counter-shell"><div className="counter-heading"><div><p className="eyebrow">LIVE QUEUE</p><h1>Counter</h1></div><div className="counter-heading-actions"><button className="secondary" type="button" onClick={openShiftSummary}>End today’s shift</button><div className="connection"><span className="live-dot" />Live · updated now</div></div></div>{error && <p className="error">{error}</p>}{loading ? <p className="loading-copy">Loading live queue…</p> : <div className="counter-list">{barbers.map((b) => <CounterRow key={b.id} barber={b} onAction={action} />)}</div>}<div className="counter-footer"><span>Live queue · {barbers.reduce((total, barber) => total + barber.queue, 0)} waiting</span><span>Screen stays awake</span></div>{walkIn.open && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeWalkIn(); }}><form className="walkin-modal" onSubmit={submitWalkIn}><div className="modal-heading"><div><p className="eyebrow">COUNTER ACTION</p><h2>Add walk-in</h2><p>Put a customer directly into today’s live queue.</p></div><button className="modal-close" type="button" aria-label="Close walk-in form" onClick={closeWalkIn}>×</button></div><label>Customer name<input autoFocus value={walkIn.name} onChange={(event) => setWalkIn((current) => ({ ...current, name: event.target.value }))} placeholder="e.g. Rahul" /></label><label>Phone number<input inputMode="numeric" value={walkIn.phone} onChange={(event) => setWalkIn((current) => ({ ...current, phone: event.target.value }))} placeholder="10-digit number" /></label><label>Barber<select value={walkIn.barberId} onChange={(event) => setWalkIn((current) => ({ ...current, barberId: event.target.value }))}><option value="">Any available barber</option>{availableBarbers.map((barber) => <option key={barber.id} value={barber.id}>{barber.name}</option>)}</select></label><label>Service<select value={walkIn.serviceId} onChange={(event) => setWalkIn((current) => ({ ...current, serviceId: event.target.value }))}><option value="">Choose a service</option>{services.map((service) => <option key={service.id} value={service.id}>{service.name} · {service.minutes} min</option>)}</select></label><div className="modal-actions"><button className="secondary" type="button" onClick={closeWalkIn}>Cancel</button><button className="primary" type="submit" disabled={walkIn.submitting}>{walkIn.submitting ? 'Adding…' : 'Add to queue'}</button></div></form></div>}{completion.open && <div className="modal-backdrop" role="presentation"><form className="walkin-modal" onSubmit={submitCompletion}><div className="modal-heading"><div><p className="eyebrow">COMPLETE SERVICE</p><h2>{completion.customerName}</h2><p>{completion.serviceName}</p></div><button className="modal-close" type="button" aria-label="Close completion form" onClick={() => setCompletion((current) => ({ ...current, open: false }))}>×</button></div><label>Amount received<input autoFocus type="number" min="0" step="0.01" value={completion.amount} onChange={(event) => setCompletion((current) => ({ ...current, amount: event.target.value }))} placeholder="e.g. 500" required /></label><label>Notes <span className="optional-label">(optional)</span><textarea value={completion.notes} onChange={(event) => setCompletion((current) => ({ ...current, notes: event.target.value }))} placeholder="Add any service notes…" maxLength="2000" /></label><div className="modal-actions"><button className="secondary" type="button" onClick={() => setCompletion((current) => ({ ...current, open: false }))}>Cancel</button><button className="primary" type="submit" disabled={completion.submitting}>{completion.submitting ? 'Saving…' : 'Complete service'}</button></div></form></div>}{shiftSummary.open && <div className="modal-backdrop" role="presentation"><section className="walkin-modal"><div className="modal-heading"><div><p className="eyebrow">END OF DAY</p><h2>Today’s shift summary</h2><p>Completed services and payments recorded today.</p></div><button className="modal-close" type="button" aria-label="Close shift summary" onClick={() => setShiftSummary({ open: false, rows: [] })}>×</button></div><div className="summary-total"><div><span>Services completed</span><strong>{summaryCount}</strong></div><div><span>Total received</span><strong>₹{summaryTotal.toFixed(2)}</strong></div></div><div className="summary-list">{summaryGroups.length ? summaryGroups.map((group) => <details className="summary-barber" key={group.barber_name}><summary><strong>{group.barber_name}</strong><span>{group.customers.length} services · ₹{group.total_amount.toFixed(2)}</span></summary><div className="summary-customers">{group.customers.map((row) => <div className="summary-customer" key={`${row.token}-${row.completed_at}`}><div><strong>{row.customer_name}</strong><span>Token {row.token} · {formatIndianDateTime(row.completed_at)}</span>{row.notes && <span>{row.notes}</span>}</div><strong>₹{Number(row.amount || 0).toFixed(2)}</strong></div>)}</div></details>) : <p className="loading-copy">No completed services recorded today.</p>}</div><p className="summary-warning">Unfinished customers will be cancelled and can join again tomorrow.</p><div className="modal-actions"><button className="secondary" type="button" onClick={() => setShiftSummary({ open: false, rows: [] })}>Close summary</button><button className="secondary danger-action" type="button" onClick={closeTodayShift}>Close shift &amp; reset queue</button></div></section></div>}{toast && <div className="toast"><Mark />{toast}</div>}</main>;
}

function BarberManagement() {
  const [barbers, setBarbers] = useState([]);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const loadBarbers = async () => {
    const [{ data, error: barberError }, { data: statuses, error: statusError }] = await Promise.all([
      supabase.from('barbers').select('id, name, is_active').order('name'),
      supabase.from('barber_status').select('barber_id, status'),
    ]);
    if (barberError || statusError) { setError('We could not load the barbers.'); return; }
    setBarbers((data || []).map((barber) => ({ ...barber, status: statuses?.find((item) => item.barber_id === barber.id)?.status || 'available' })).sort((a, b) => Number(b.is_active) - Number(a.is_active) || a.name.localeCompare(b.name)));
    setLoading(false);
  };
  useEffect(() => { loadBarbers(); }, []);
  const addBarber = async (event) => {
    event.preventDefault();
    setError('');
    setMessage('');
    const trimmedName = name.trim();
    if (trimmedName.length < 2) { setError('Enter a barber name.'); return; }
    const { error: addError } = await supabase.rpc('owner_add_barber', { p_name: trimmedName });
    if (addError) { setError(addError.message); return; }
    setName('');
    setMessage('Barber added.');
    loadBarbers();
  };
  const toggleActive = async (barber) => {
    const { error: updateError } = await supabase.rpc('owner_set_barber_active', { p_barber_id: barber.id, p_is_active: !barber.is_active });
    if (updateError) { setError(updateError.message); return; }
    setMessage(`${barber.name} is now ${barber.is_active ? 'inactive' : 'active'}.`);
    loadBarbers();
  };
  const setStatus = async (barber, nextStatus) => {
    setError('');
    setMessage('');
    const { error: updateError } = await supabase.rpc('owner_set_barber_status', { p_barber_id: barber.id, p_status: nextStatus });
    if (updateError) { setError(updateError.message); return; }
    const statusLabel = { available: 'Available', break: 'Break', off: 'Unavailable' }[nextStatus];
    setMessage(`${barber.name} is now ${statusLabel}.`);
    loadBarbers();
  };
  return <main className="counter-shell"><div className="counter-heading"><div><p className="eyebrow">OWNER SETTINGS</p><h1>Barbers</h1></div></div><form className="add-barber-form" onSubmit={addBarber}><input value={name} onChange={(event) => setName(event.target.value)} placeholder="Barber name" /><button className="primary" type="submit">Add barber</button></form>{error && <p className="error">{error}</p>}{message && <p className="success-copy">{message}</p>}{loading ? <p className="loading-copy">Loading barbers…</p> : <div className="barber-admin-list">{barbers.map((barber) => { const statusLabel = { available: 'Available', break: 'Break', off: 'Unavailable' }[barber.status]; return <article className={`barber-admin-row ${barber.is_active ? '' : 'inactive-row'}`} key={barber.id}><div className="barber-name-block"><div className="barber-title"><span className={`state-pill ${barber.is_active ? `state-${barber.status}` : 'state-inactive'}`}>{barber.is_active ? statusLabel : 'Inactive'}</span><strong>{barber.name}</strong>{barber.is_active && <span className="system-pill">Active</span>}</div><span className={`system-state ${barber.is_active ? 'system-active' : 'system-inactive'}`}>{barber.is_active ? 'Active in system' : 'Inactive in system'}</span></div>{barber.is_active && <label className="status-control"><span>Work status</span><select value={barber.status} onChange={(event) => setStatus(barber, event.target.value)}><option value="available">Available</option><option value="break">Break</option><option value="off">Unavailable</option></select></label>}<button className={`admin-toggle ${barber.is_active ? 'deactivate-button' : 'activate-button'}`} onClick={() => toggleActive(barber)}>{barber.is_active ? 'Deactivate' : 'Activate'}</button></article>; })}</div>}</main>;
}

function CustomerAuth({ onAuthenticated }) {
  const [mode, setMode] = useState('login');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [otp, setOtp] = useState('');
  const [step, setStep] = useState('phone');
  const [newPin, setNewPin] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const submitLogin = async (event) => {
    event.preventDefault();
    setError('');
    setLoading(true);
    const { data: profile, error: loginError } = await supabase.rpc('customer_get_profile', { p_phone: phone, p_pin: pin });
    if (loginError) setError('Phone number or PIN is incorrect.');
    else {
      const account = Array.isArray(profile) ? profile[0] : profile;
      onAuthenticated({ phone, pin, full_name: account?.full_name || 'Customer' });
    }
    setLoading(false);
  };
  const sendOtp = (event) => {
    event.preventDefault();
    if (fullName.trim().length < 2) { setError('Enter your full name.'); return; }
    if (phone.replace(/\D/g, '').length < 10) { setError('Enter a valid 10-digit phone number.'); return; }
    setError('');
    setStep('otp');
  };
  const verifySignup = async (event) => {
    event.preventDefault();
    if (otp !== DEVELOPMENT_OTP) { setError('The OTP is incorrect.'); return; }
    setError('');
    setLoading(true);
    const { data, error: createError } = await supabase.rpc('customer_create_account', { p_phone: phone, p_full_name: fullName });
    if (createError) {
      setError(createError.message.includes('already exists') ? 'An account already exists. Please use Log in.' : createError.message);
      setLoading(false);
      return;
    }
    const account = Array.isArray(data) ? data[0] : data;
    setNewPin(account.login_pin);
    setLoading(false);
  };
  if (newPin) return <main className="customer-shell"><section className="intro"><p className="eyebrow">ACCOUNT CREATED</p><h1>Save your PIN</h1><p className="lede">You’ll use this PIN with your phone number to log in next time.</p></section><div className="join-card pin-onboarding"><div className="pin-card"><span>Your private login PIN</span><strong>{newPin}</strong><small>Save it somewhere private. We cannot show it again.</small></div><button className="primary full" type="button" onClick={() => onAuthenticated({ phone, pin: newPin, full_name: fullName.trim() })}>Continue to the app</button></div></main>;
  return <main className="customer-shell"><section className="intro"><p className="eyebrow">WELCOME TO RAVI SALON</p><h1>{mode === 'login' ? 'Log in first' : 'Create your account'}</h1><p className="lede">{mode === 'login' ? 'Use your phone number and private PIN before joining the queue.' : 'Save your name and phone once, then use them for every queue visit.'}</p></section><form className="join-card" onSubmit={mode === 'login' ? submitLogin : step === 'phone' ? sendOtp : verifySignup}>{mode === 'login' ? <><label>Phone number<input inputMode="numeric" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="10-digit number" required /></label><label>Private PIN<input inputMode="numeric" value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="6-digit PIN" maxLength="6" required /></label></> : step === 'phone' ? <><label>Full name<input autoFocus value={fullName} onChange={(event) => setFullName(event.target.value)} placeholder="e.g. Rahul Sharma" required /></label><label>Phone number<input inputMode="numeric" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="10-digit number" required /></label></> : <><label>OTP<input autoFocus inputMode="numeric" value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="6-digit OTP" maxLength="6" required /></label><p className="dev-otp">Development OTP: {DEVELOPMENT_OTP}</p></>}{error && <p className="error">{error}</p>}<button className="primary full" type="submit" disabled={loading}>{loading ? 'Please wait…' : mode === 'login' ? 'Log in' : step === 'phone' ? 'Send OTP' : 'Verify and create account'}</button>{mode === 'login' ? <button className="secondary full" type="button" onClick={() => { setMode('signup'); setStep('phone'); setError(''); }}>New customer? Sign up</button> : <button className="secondary full" type="button" onClick={() => { setMode('login'); setStep('phone'); setError(''); }}>Already have an account? Log in</button>}<p className="privacy">This is a development OTP flow. Real SMS verification will replace it before launch.</p></form></main>;
}

function CustomerHistory({ auth, onSignOut, onOpenQueue }) {
  const [history, setHistory] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const loadHistory = async () => {
    setError('');
    setLoading(true);
    const { data, error: loginError } = await supabase.rpc('customer_get_history', { p_phone: auth.phone, p_pin: auth.pin });
    if (loginError) {
      setHistory(null);
      setError('Phone number or PIN is incorrect.');
    } else {
      setHistory(data || []);
    }
    setLoading(false);
  };
  useEffect(() => { loadHistory(); }, [auth.phone, auth.pin]);
  const statusLabel = { waiting: 'Waiting', heads_up_sent: 'Heads up sent', confirm_asked: 'Confirmation requested', confirmed: 'Confirmed', in_service: 'In service', done: 'Completed', cancelled: 'Cancelled', skipped: 'Skipped', no_show: 'No-show' };
  return <main className="customer-shell history-shell"><section className="intro"><p className="eyebrow">YOUR VISITS</p><h1>My history</h1><p className="lede">Your current queue and previous visits.</p></section>{loading ? <p className="loading-copy">Loading history…</p> : error ? <section className="join-card"><p className="error">{error}</p><button className="secondary full" type="button" onClick={onSignOut}>Sign out</button></section> : <section className="history-card"><div className="history-toolbar"><div><p className="eyebrow">ACCOUNT HISTORY</p><h2>{history?.length ? `${history[0].customer_name}'s visits` : 'No visits yet'}</h2></div><button className="secondary" type="button" onClick={onSignOut}>Sign out</button></div>{history?.length ? <div className="history-list">{history.map((item) => <article className={`history-entry ${item.is_current ? 'current-history-entry' : ''}`} key={item.id}><div><strong>Token {item.token}</strong><span>{formatIndianDateTime(item.joined_at)}</span></div><div><span>{item.barber_name || 'Barber'} · {item.service_name}</span><span className={`history-status history-${item.status}`}>{statusLabel[item.status] || item.status}</span></div>{item.is_current && <button className="primary history-open" type="button" onClick={() => onOpenQueue(item.access_secret)}>Open active queue</button>}</article>)}</div> : <p className="loading-copy">No queue visits are linked to this phone number yet.</p>}</section>}</main>;
}

function StaffGate() {
  const [session, setSession] = useState(null);
  const [role, setRole] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [staffView, setStaffView] = useState('counter');

  const loadStaffSession = async (nextSession) => {
    if (!nextSession) {
      setSession(null);
      setRole('');
      return;
    }
    const { data, error: staffError } = await supabase.from('staff').select('role').eq('user_id', nextSession.user.id).maybeSingle();
    if (staffError || !data) {
      await supabase.auth.signOut();
      setSession(null);
      setRole('');
      setError('This account is not authorized for the staff area.');
      return;
    }
    setSession(nextSession);
    setRole(data.role);
    setError('');
  };

  useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!mounted) return;
      await loadStaffSession(data.session);
      if (mounted) setLoading(false);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (mounted) loadStaffSession(nextSession);
    });
    return () => { mounted = false; listener.subscription.unsubscribe(); };
  }, []);

  const signIn = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    const { data, error: authError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (authError) setError('The email or password is incorrect.');
    else await loadStaffSession(data.session);
    setSubmitting(false);
  };

  if (loading) return <main className="customer-shell restore-shell"><p className="loading-copy">Checking staff access…</p></main>;
  if (!session) return <main className="customer-shell"><section className="intro"><p className="eyebrow">RAVI SALON STAFF</p><h1>Admin access</h1><p className="lede">Sign in to manage the salon queue.</p></section><form className="join-card staff-card" onSubmit={signIn}><label>Staff email<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="username" required /></label><label>Password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" required /></label>{error && <p className="error">{error}</p>}<button className="primary full" type="submit" disabled={submitting}>{submitting ? 'Signing in…' : 'Sign in'}</button><p className="privacy">Only authorized staff accounts can access this area.</p></form></main>;
  return <><div className="staff-toolbar"><span>Signed in as {role}</span>{role === 'owner' && <><button className="secondary" onClick={() => setStaffView('counter')}>Counter</button><button className="secondary" onClick={() => setStaffView('barbers')}>Barbers</button></>}<button className="secondary" onClick={() => supabase.auth.signOut()}>Sign out</button></div>{staffView === 'barbers' && role === 'owner' ? <BarberManagement /> : <CounterView />}</>;
}

function App() {
  const [mode, setMode] = useState('join'); const [entry, setEntry] = useState(null); const [customerAuth, setCustomerAuth] = useState(() => { try { const stored = sessionStorage.getItem('salon_customer_session'); return stored ? JSON.parse(stored) : null; } catch { return null; } }); const [notice, setNotice] = useState(''); const [restoringEntry, setRestoringEntry] = useState(true);
  useEffect(() => {
    if (!customerAuth?.phone || !customerAuth?.pin || customerAuth.full_name) return;
    supabase.rpc('customer_get_profile', { p_phone: customerAuth.phone, p_pin: customerAuth.pin }).then(({ data, error }) => {
      if (error) return;
      const profile = Array.isArray(data) ? data[0] : data;
      if (!profile?.full_name) return;
      const nextAuth = { ...customerAuth, full_name: profile.full_name };
      sessionStorage.setItem('salon_customer_session', JSON.stringify(nextAuth));
      setCustomerAuth(nextAuth);
    });
  }, [customerAuth?.phone, customerAuth?.pin, customerAuth?.full_name]);
  useEffect(() => {
    let mounted = true;
    const restoreEntry = async () => {
      const accessSecret = new URLSearchParams(window.location.search).get('entry');
      if (!accessSecret) {
        if (mounted) setRestoringEntry(false);
        return;
      }

      const [{ data: entryRows, error: entryError }, { data: barbers, error: barberError }, { data: services, error: serviceError }] = await Promise.all([
        supabase.rpc('get_queue_entry', { p_access_secret: accessSecret }),
        supabase.from('barbers').select('id, name').eq('is_active', true),
        supabase.from('services').select('id, name').eq('is_active', true),
      ]);
      if (!mounted) return;

      if (entryError || barberError || serviceError) {
        setNotice('We could not restore your queue entry. Please try refreshing again.');
        setRestoringEntry(false);
        return;
      }

      const restored = Array.isArray(entryRows) ? entryRows[0] : entryRows;
      if (!restored) {
        window.history.replaceState({}, '', window.location.pathname);
        setNotice('This queue link is no longer active. You can join the queue again.');
        setRestoringEntry(false);
        return;
      }

      const terminalStatuses = ['done', 'cancelled', 'skipped', 'no_show'];
      if (terminalStatuses.includes(restored.status)) {
        window.history.replaceState({}, '', window.location.pathname);
        setNotice('This queue entry is no longer active. You can join the queue again.');
        setRestoringEntry(false);
        return;
      }

      setEntry({
        ...restored,
        access_secret: accessSecret,
        barberName: barbers?.find((item) => item.id === restored.barber_id)?.name || 'Assigned barber',
        serviceName: services?.find((item) => item.id === restored.service_id)?.name || 'Service',
      });
      setRestoringEntry(false);
    };
    restoreEntry();
    return () => { mounted = false; };
  }, []);
  useEffect(() => {
    if (!entry?.phone || !customerAuth?.phone) return;
    if (normalizePhoneForComparison(entry.phone) !== normalizePhoneForComparison(customerAuth.phone)) {
      setEntry(null);
      window.history.replaceState({}, '', window.location.pathname);
      setNotice('This queue link belongs to a different phone number.');
    }
  }, [entry, customerAuth]);
  const changeMode = (nextMode) => { setMode(nextMode); setNotice(''); };
  const authenticateCustomer = (auth) => { sessionStorage.setItem('salon_customer_session', JSON.stringify(auth)); setCustomerAuth(auth); setNotice('You’re signed in.'); };
  const signOutCustomer = () => { sessionStorage.removeItem('salon_customer_session'); setCustomerAuth(null); setEntry(null); setMode('join'); setNotice('You’ve been signed out.'); window.history.replaceState({}, '', window.location.pathname); };
  const openActiveQueue = async (accessSecret) => {
    const [{ data: entryRows, error: entryError }, { data: barbers }, { data: services }] = await Promise.all([
      supabase.rpc('get_queue_entry', { p_access_secret: accessSecret }),
      supabase.from('barbers').select('id, name').eq('is_active', true),
      supabase.from('services').select('id, name').eq('is_active', true),
    ]);
    const activeEntry = Array.isArray(entryRows) ? entryRows[0] : entryRows;
    if (entryError || !activeEntry) {
      setNotice('This queue is no longer active.');
      return;
    }
    setEntry({ ...activeEntry, access_secret: accessSecret, barberName: barbers?.find((item) => item.id === activeEntry.barber_id)?.name || 'Assigned barber', serviceName: services?.find((item) => item.id === activeEntry.service_id)?.name || 'Service' });
    setMode('join');
    window.history.replaceState({}, '', `?entry=${encodeURIComponent(accessSecret)}`);
    setNotice('Active queue opened.');
  };
  const joined = (details) => { setEntry({ ...details, login_pin: details.login_pin || customerAuth?.pin }); setRestoringEntry(false); window.history.replaceState({}, '', `?entry=${encodeURIComponent(details.access_secret)}`); setNotice(`Token ${details.token} created. Keep this page open for live updates.`); };
  const statusAction = async (type, value) => {
    if (type === 'changeBarber') {
      const accessSecret = entry?.access_secret || new URLSearchParams(window.location.search).get('entry');
      if (!accessSecret) {
        setNotice('We could not identify this queue entry. Please refresh and try again.');
        return;
      }
      setNotice('Changing your barber…');
      const { data, error } = await supabase.rpc('customer_change_barber', {
        p_access_secret: accessSecret,
        p_barber_id: value || null,
      });
      if (error) {
        setNotice(error.message || 'We could not change your barber. Please try again.');
        return;
      }
      const assigned = Array.isArray(data) ? data[0] : data;
      if (!assigned) {
        setNotice('No barber is available right now.');
        return;
      }
      setEntry((current) => ({ ...current, barber_id: assigned.assigned_barber_id, barberName: assigned.assigned_barber_name }));
      setNotice(`You’re now in ${assigned.assigned_barber_name}'s queue.`);
      window.dispatchEvent(new Event('queue-stats-refresh'));
      window.setTimeout(() => setNotice(''), 2500);
      return;
    }
    if (type === 'leave') {
      const accessSecret = entry?.access_secret || new URLSearchParams(window.location.search).get('entry');
      if (!accessSecret) {
        setNotice('We could not identify this queue entry. Please refresh and try again.');
        return;
      }

      setNotice('Leaving the queue…');
      const { data, error } = await supabase.rpc('update_queue_entry_status', {
        p_access_secret: accessSecret,
        p_status: 'cancelled',
      });

      if (error || data !== true) {
        setNotice(error?.message || 'We could not leave the queue. Please try again.');
        return;
      }

      setEntry(null);
      setNotice('You left the queue. You can join again now.');
      window.history.replaceState({}, '', window.location.pathname);
      return;
    }

    const accessSecret = entry?.access_secret || new URLSearchParams(window.location.search).get('entry');
    if (type === 'way') {
      if (!accessSecret) {
        setNotice('We could not identify this queue entry. Please refresh and try again.');
        return;
      }

      setNotice('Confirming your place…');
      const { data, error } = await supabase.rpc('update_queue_entry_status', {
        p_access_secret: accessSecret,
        p_status: 'confirmed',
      });

      if (error || data !== true) {
        setNotice(error?.message || 'We could not confirm your place. Please try again.');
        return;
      }

      setNotice('You’re confirmed. We’ll expect you soon.');
      window.setTimeout(() => setNotice(''), 2500);
      return;
    }

    if (type === 'push') {
      if (!accessSecret) {
        setNotice('We could not identify this queue entry. Please refresh and try again.');
        return;
      }

      setNotice('Moving you back one place…');
      const { data, error } = await supabase.rpc('push_queue_entry_back_one', {
        p_access_secret: accessSecret,
      });

      if (error) {
        setNotice(error.message || 'We could not move you back. Please try again.');
        return;
      }

      setNotice(data === true ? 'You moved back one place.' : 'You are already at the back of the queue.');
      window.dispatchEvent(new Event('queue-stats-refresh'));
      window.setTimeout(() => setNotice(''), 2500);
      return;
    }

    setNotice('We’ll move you back one place when a spot opens.');
    window.setTimeout(() => setNotice(''), 2500);
  };
  const customerView = !customerAuth ? <CustomerAuth onAuthenticated={authenticateCustomer} /> : mode === 'history' ? <CustomerHistory auth={customerAuth} onSignOut={signOutCustomer} onOpenQueue={openActiveQueue} /> : restoringEntry ? <main className="customer-shell restore-shell"><p className="loading-copy">Restoring your queue entry…</p></main> : entry ? <StatusView entry={entry} onAction={statusAction} /> : <JoinView customerAuth={customerAuth} onJoined={joined} />;
  return <><Header mode={mode} setMode={changeMode} authenticated={Boolean(customerAuth)} onSignOut={signOutCustomer} />{mode === 'counter' ? <StaffGate /> : customerView} {notice && <div className="toast notice"><Mark />{notice}</div>}</>;
}

createRoot(document.getElementById('root')).render(<App />);
