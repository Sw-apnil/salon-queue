import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { supabase } from './lib/supabase';

const initialBarbers = [
  { id: 'ravi', name: 'Ravi', status: 'Available', current: 'Vikram', queue: 5, eta: 130 },
  { id: 'amit', name: 'Amit', status: 'Available', current: 'Karan', queue: 2, eta: 25 },
  { id: 'any', name: 'Any', status: 'Available', current: 'Neeraj', queue: 2, eta: 25 },
];

function Mark({ type = 'check' }) {
  return <span className={`mark mark-${type}`} aria-hidden="true">{type === 'check' ? '✓' : type === 'arrow' ? '↗' : '•'}</span>;
}

function Header({ mode, setMode }) {
  return <header className="topbar"><div className="brand"><span className="brand-dot" />Ravi Salon</div><nav className="nav-tabs" aria-label="App views"><button className={mode === 'join' ? 'active' : ''} onClick={() => setMode('join')}>Join</button><button className={mode === 'counter' ? 'active' : ''} onClick={() => setMode('counter')}>Counter</button></nav><button className="language" aria-label="Switch language">हि / EN</button></header>;
}

function BarberChoice({ barber, selected, onSelect }) {
  const eta = barber.eta_minutes ?? barber.eta ?? 0;
  const etaText = eta >= 60 ? `${Math.floor(eta / 60)}h ${eta % 60}m` : `${eta}m`;
  return <button className={`choice ${selected ? 'selected' : ''}`} onClick={onSelect} type="button"><span className="radio" /> <strong>{barber.name}</strong><span className="choice-wait">~{etaText}</span></button>;
}

function JoinView({ onJoined }) {
  const [barber, setBarber] = useState('');
  const [service, setService] = useState('');
  const [barbers, setBarbers] = useState([]);
  const [services, setServices] = useState([]);
  const [loadState, setLoadState] = useState('loading');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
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
      setService(serviceOptions?.[0]?.name || '');
      setLoadState('ready');
    };
    loadOptions();
    return () => { mounted = false; };
  }, []);
  const canJoin = loadState === 'ready' && name.trim().length > 1 && phone.replace(/\D/g, '').length >= 10;
  const submit = (e) => { e.preventDefault(); if (!canJoin) return setError('Enter your name and a 10-digit phone number.'); onJoined({ name, phone, barber, service }); };
  return <main className="customer-shell"><section className="intro"><p className="eyebrow">WELCOME TO RAVI SALON</p><h1>Join the queue</h1><p className="lede">Choose a barber, service, and share your details to get a token.</p></section><form className="join-card" onSubmit={submit}><fieldset><legend>Choose barber</legend>{loadState === 'loading' ? <p className="loading-copy">Checking today’s queue…</p> : <div className="choices">{barbers.map((b) => <BarberChoice key={b.id} barber={b} selected={barber === b.id} onSelect={() => setBarber(b.id)} />)}</div>}</fieldset><label>Service<select value={service} onChange={(e) => setService(e.target.value)} disabled={loadState !== 'ready'}>{services.map((item) => <option key={item.id} value={item.name}>{item.name} · {item.minutes} min</option>)}</select></label><label>Your name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Rahul" /></label><label>Phone number<input inputMode="numeric" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="10-digit number" /></label>{error && <p className="error">{error}</p>}<button className="primary full" type="submit" disabled={!canJoin}>Get my token <span>→</span></button><p className="privacy">No account needed. We’ll only use this to update your place in line.</p></form></main>;
}

function StatusView({ entry, onAction }) {
  return <main className="customer-shell status-shell"><section className="status-banner"><Mark /><div><strong>You’re in the queue</strong><p>We’ll keep your spot updated here in real time.</p></div></section><div className="token-block"><span>Token</span><strong>14</strong></div><div className="status-stats"><div><span>Position</span><strong>3</strong></div><div><span>About</span><strong>25 minutes</strong></div></div><dl className="details"><div><dt>Barber</dt><dd>{entry.barber === 'ravi' ? 'Ravi' : entry.barber === 'amit' ? 'Amit' : 'Any available'}</dd></div><div><dt>Service</dt><dd>{entry.service}</dd></div><div><dt>Your name</dt><dd>{entry.name}</dd></div><div><dt>Phone</dt><dd>{entry.phone}</dd></div></dl><p className="updated"><span className="live-dot" /> Updated just now · live</p><div className="stacked-actions"><button className="primary full" onClick={() => onAction('way')}>I’m on my way</button><button className="secondary full" onClick={() => onAction('push')}>Push me back</button><button className="secondary full" onClick={() => onAction('leave')}>Leave queue</button></div></main>;
}

function CounterRow({ barber, onAction }) {
  return <article className={`counter-row ${barber.status !== 'Available' ? 'muted-row' : ''}`}><div className="barber-identity"><h2>{barber.name}</h2><button className={`status-toggle ${barber.status.toLowerCase()}`} onClick={() => onAction(barber.id, 'status')}>{barber.status}<span>⌄</span></button></div><div className="customer-info"><span>Current customer</span><strong>{barber.current || 'No one waiting'}</strong><div className="metrics"><div><span>Queue</span><strong>{barber.queue}</strong></div><div><span>ETA</span><strong>~{barber.eta >= 60 ? `${Math.floor(barber.eta / 60)}h ${barber.eta % 60}m` : `${barber.eta}m`}</strong></div></div></div><div className="row-actions"><div><button className="primary next" onClick={() => onAction(barber.id, 'next')}>Next</button><button className="secondary skip" onClick={() => onAction(barber.id, 'skip')}>Skip</button></div><button className="secondary walkin" onClick={() => onAction(barber.id, 'walkin')}>＋ Add walk-in</button></div></article>;
}

function CounterView() {
  const [barbers, setBarbers] = useState(initialBarbers);
  const [toast, setToast] = useState('');
  const action = (id, type) => { setBarbers((current) => current.map((b) => { if (b.id !== id) return b; if (type === 'next') return { ...b, current: 'Next customer', queue: Math.max(0, b.queue - 1), eta: Math.max(0, b.eta - 15) }; if (type === 'skip') return { ...b, current: 'Skipped — ready for next', queue: Math.max(0, b.queue - 1) }; if (type === 'status') return { ...b, status: b.status === 'Available' ? 'Break' : 'Available' }; return b; })); setToast(type === 'walkin' ? 'Walk-in added to the queue' : type === 'status' ? 'Barber status updated' : `${type === 'next' ? 'Next customer called' : 'Customer skipped'}`); window.setTimeout(() => setToast(''), 2200); };
  return <main className="counter-shell"><div className="counter-heading"><div><p className="eyebrow">THURSDAY · 3 DECEMBER</p><h1>Counter</h1></div><div className="connection"><span className="live-dot" />Live · updated now</div></div><div className="counter-list">{barbers.map((b) => <CounterRow key={b.id} barber={b} onAction={action} />)}</div><div className="counter-footer"><span>Today’s queue · 9 customers</span><span>Screen stays awake</span></div>{toast && <div className="toast"><Mark />{toast}</div>}</main>;
}

function App() {
  const [mode, setMode] = useState('join'); const [entry, setEntry] = useState(null); const [notice, setNotice] = useState('');
  const changeMode = (nextMode) => { setMode(nextMode); setNotice(''); };
  const joined = (details) => { setEntry(details); setNotice('Token 14 created. Keep this page open for live updates.'); };
  const statusAction = (type) => { if (type === 'leave') setEntry(null); else { setNotice(type === 'push' ? 'We’ll move you back when a spot opens.' : 'Great — we’ll expect you soon.'); window.setTimeout(() => setNotice(''), 2500); } };
  return <><Header mode={mode} setMode={changeMode} />{mode === 'counter' ? <CounterView /> : entry ? <StatusView entry={entry} onAction={statusAction} /> : <JoinView onJoined={joined} />} {notice && <div className="toast notice"><Mark />{notice}</div>}</>;
}

createRoot(document.getElementById('root')).render(<App />);
