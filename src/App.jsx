import React, { useEffect, useMemo, useRef, useState } from 'react';
import { SAMPLE_LIST, ALL_SAMPLE_URLS, ROWS, MAX_LISTINGS, BASE_MODEL, LETTERS, validate, fetchListing } from './data.js';
import { verdict, shortMismatch } from './verdict.js';
import { Icon, Button, Badge, Chip, Toggle, Alert, AppBar, Sheet, Toast, ListingCard, Segmented, Stepper, Accordion, Hint, DuelCard, DuelBody, Lightbox, SellerCard } from './ui.jsx';

const LOAD_MS = 900;
const statusLabel = { missing: 'Не вказано', mismatch: 'Розбіжність', risk: 'Месенджер' };

export default function App({ mode, setMode, resetKey, onReset }) {
  const [screen, setScreen] = useState('home');
  const [ts, setTsState] = useState(() => { try { return localStorage.getItem('sc-ts') || '1'; } catch { return '1'; } }); // розмір тексту
  const setTs = (v) => { setTsState(v); try { localStorage.setItem('sc-ts', v); } catch { /* приватний режим */ } };
  const [listings, setListings] = useState([]); // {..., letter}
  const [inCmp, setInCmp] = useState(new Set()); // ключі оголошень, позначених «У порівнянні»
  const [url, setUrl] = useState('');
  const [error, setError] = useState(null); // {kind, message}
  // Перевірка під час введення: через 350 мс після останнього символу
  const [live, setLive] = useState(null); // null | {ok, message, host}
  useEffect(() => {
    if (!url.trim()) { setLive(null); return; }
    const t = setTimeout(() => setLive(validate(url, listings)), 350);
    return () => clearTimeout(t);
  }, [url, listings]);
  const [loadError, setLoadError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [focused, setFocused] = useState(false);
  const [onlyDiff, setOnlyDiff] = useState(false);
  const [openGroups, setOpenGroups] = useState({ main: true });
  const toggleGroup = (k) => setOpenGroups((g) => ({ ...g, [k]: !g[k] }));
  const [discarded, setDiscarded] = useState([]); // ключі відкинутих у попарному порівнянні
  const [slots, setSlots] = useState([null, null]);
  const [waiting, setWaiting] = useState(null);
  const [photo, setPhoto] = useState(null); // {key, index}: фото на весь екран
  const appRef = useRef(null);
  const [excluded, setExcluded] = useState(new Set());
  const [qScope, setQScope] = useState('pair'); // 'pair' | 'all' | 'candidate'
  const [qBack, setQBack] = useState('compare');
  const [sheet, setSheet] = useState(null); // {kind:'issue', ...} | {kind:'choose'} | {kind:'settings'}
  const [chooseIdx, setChooseIdx] = useState(null);
  const [candidate, setCandidate] = useState(null);
  const [toast, setToast] = useState(null);
  const [copyFallback, setCopyFallback] = useState(null);
  const [bump, setBump] = useState(0);
  const timer = useRef(null);
  const toastTimer = useRef(null);
  const inputRef = useRef(null);
  const bodyRef = useRef(null);

  // Скидання з бічної панелі
  useEffect(() => {
    if (!resetKey) return;
    clearTimeout(timer.current);
    setScreen('home'); setListings([]); setInCmp(new Set()); setUrl(''); setError(null); setLoadError(null); setLoading(false);
    setOnlyDiff(false); setOpenGroups({ main: true }); setDiscarded([]); setSlots([null, null]); setWaiting(null); setExcluded(new Set()); setQScope('pair'); setQBack('compare'); setSheet(null); setCandidate(null); setCopyFallback(null);
    showToast(null);
  }, [resetKey]);

  useEffect(() => { bodyRef.current?.scrollTo(0, 0); }, [screen]);
  // Системна кнопка «Назад» (жест на телефоні) працює всередині застосунку, а не закриває сайт
  const backRef = useRef(null);
  backRef.current = () => {
    if (photo) { setPhoto(null); return true; }
    if (sheet) { setSheet(null); return true; }
    const parent = { add: 'home', compare: 'home', questions: qBack, done: 'compare' }[screen];
    if (parent) { go(parent); return true; }
    return false;
  };
  useEffect(() => {
    try { history.pushState({ sc: 1 }, ''); } catch { /* sandbox */ }
    const onPop = () => { if (backRef.current && backRef.current()) { try { history.pushState({ sc: 1 }, ''); } catch { /* */ } } };
    addEventListener('popstate', onPop);
    return () => removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => () => { clearTimeout(timer.current); clearTimeout(toastTimer.current); }, []);

  function showToast(t) {
    clearTimeout(toastTimer.current);
    if (!t) { setToast(null); return; }
    const id = Date.now();
    setToast({ ...t, id });
    toastTimer.current = setTimeout(() => setToast((cur) => (cur && cur.id === id ? null : cur)), t.ms || 4000);
  }

  function go(next) {
    if (loading) { clearTimeout(timer.current); setLoading(false); } // вихід під час завантаження скасовує запит
    setSheet(null);
    setScreen(next);
  }

  // ---------- Додавання ----------
  const full = listings.length >= MAX_LISTINGS;
  function freeLetter(list) { return LETTERS.find((L) => !list.some((l) => l.letter === L)); }

  function submit(e) {
    e?.preventDefault();
    if (loading || full) return; // повторне натискання під час завантаження ігнорується
    setLoadError(null);
    const v = validate(url, listings);
    if (!v.ok) { setError(v); inputRef.current?.focus(); return; }
    setError(null);
    setLoading(true);
    timer.current = setTimeout(() => {
      setLoading(false);
      const res = fetchListing(v);
      if (!res.ok) { setLoadError(res.message); return; }
      const letter = freeLetter(listings);
      const next = [...listings, { ...res.data, letter }];
      setListings(next);
      // Ту саму модель одразу додаємо до порівняння; іншу модель користувач додає сам (див. попередження)
      if (res.data.model === BASE_MODEL) setInCmp((s) => new Set(s).add(res.data.key));
      setUrl('');
      // Пара складається сама: щойно в порівнянні двоє, одразу відкриваємо таблицю
      const joins = res.data.model === BASE_MODEL;
      const nActive = cmp.filter((l) => !discarded.includes(l.key)).length + (joins ? 1 : 0);
      setWaiting(null);
      if (joins && nActive >= 2) {
        setScreen('compare');
        showToast({ type: 'success', text: nActive > 2 ? `${letter} додано в чергу` : `${letter} додано, порівнюємо`, action: 'Скасувати', undo: { kind: 'add', key: res.data.key } });
      } else if (joins) {
        setScreen('add');
        showToast({ type: 'success', text: `${letter} додано. Додайте ще одне, щоб порівняти`, action: 'Скасувати', undo: { kind: 'add', key: res.data.key } });
      } else {
        setScreen('home');
        showToast({ type: 'success', text: `${letter} додано`, action: 'Скасувати', undo: { kind: 'add', key: res.data.key } });
      }
    }, LOAD_MS);
  }

  // Демо: додає всі приклади одразу, пропускаючи ті, що вже є
  function addAllSamples() {
    let list = [...listings]; const add = [];
    for (const u of ALL_SAMPLE_URLS) {
      const v = validate(u, list); if (!v.ok) continue;
      const res = fetchListing(v); if (!res.ok) continue;
      const item = { ...res.data, letter: freeLetter(list) }; list = [...list, item]; add.push(item);
    }
    if (!add.length) { showToast({ type: 'success', text: 'Усі приклади вже додано', ms: 2500 }); return; }
    setListings(list);
    setInCmp((s) => { const n = new Set(s); add.forEach((l) => { if (l.model === BASE_MODEL) n.add(l.key); }); return n; });
    setUrl(''); setError(null); setLoadError(null); setWaiting(null);
    const nActive = cmp.filter((l) => !discarded.includes(l.key)).length + add.filter((l) => l.model === BASE_MODEL).length;
    setScreen(nActive >= 2 ? 'compare' : 'home');
    showToast({ type: 'success', text: `Додано оголошень: ${add.length}` });
  }

  function removeListing(key) {
    const idx = listings.findIndex((l) => l.key === key);
    const removed = listings[idx];
    setListings(listings.filter((l) => l.key !== key));
    if (candidate === key) setCandidate(null);
    showToast({ type: 'success', text: `Оголошення ${removed.letter} прибрано`, action: 'Скасувати', undo: { kind: 'remove', item: removed, idx } });
  }

  function onToastAction() {
    const t = toast; if (!t) return;
    if (t.undo?.kind === 'add') setListings((ls) => ls.filter((l) => l.key !== t.undo.key));
    if (t.undo?.kind === 'remove') setListings((ls) => { const c = [...ls]; c.splice(t.undo.idx, 0, t.undo.item); return c; });
    if (t.undo?.kind === 'candidate') { setCandidate(t.undo.prev); setScreen('compare'); }
    if (t.undo?.kind === 'discard') { setDiscarded(t.undo.discarded); setSlots(t.undo.slots); setCandidate(t.undo.candidate); setWaiting(null); setScreen('compare'); }
    if (t.retry) { showToast(null); copyQuestions(); return; }
    showToast(t.undo ? { type: 'success', text: 'Дію скасовано', ms: 2000 } : null);
  }

  // ---------- Порівняння ----------
  const cmp = listings.filter((l) => inCmp.has(l.key));
  function toggleCompare(key) {
    setInCmp((s) => { const n = new Set(s); n.has(key) ? n.delete(key) : n.add(key); return n; });
  }
  // Попарне порівняння «переможець лишається»: у таблиці двоє, решта чекає в черзі
  const active = cmp.filter((l) => !discarded.includes(l.key));
  const duelKeys = (() => {
    const keys = active.map((l) => l.key);
    const n = slots.map((k) => (keys.includes(k) ? k : null));
    for (let i = 0; i < 2; i++) if (!n[i]) n[i] = keys.find((k) => !n.includes(k)) || null;
    return n;
  })();
  const visible = duelKeys.map((k) => active.find((l) => l.key === k)).filter(Boolean);
  const queue = active.filter((l) => !duelKeys.includes(l.key));
  const gone = discarded.map((k) => listings.find((l) => l.key === k)).filter(Boolean);
  const otherModel = listings.filter((l) => l.model !== BASE_MODEL);
  const waitingL = waiting && active.length === 1 ? active.find((l) => l.key === waiting) : null;

  function discard(key) {
    const prev = { discarded, slots: duelKeys, candidate };
    const idx = duelKeys.indexOf(key);
    const l = listings.find((x) => x.key === key);
    const nextSlots = [...duelKeys];
    nextSlots[idx] = queue[0]?.key || null;
    setSlots(nextSlots);
    setDiscarded([...discarded, key]);
    if (!queue.length) {
      // Черга порожня: лишився один. Нічого не обираємо за людину, а пропонуємо додати наступного суперника
      const winner = visible.find((x) => x.key !== key);
      if (winner) {
        setWaiting(winner.key);
        setScreen('add');
        showToast({ type: 'success', text: `${l.letter} прибрано, черга порожня`, action: 'Скасувати', undo: { kind: 'discard', ...prev }, ms: 5000 });
        return;
      }
    }
    showToast({ type: 'success', text: queue[0] ? `${l.letter} замінено на ${queue[0].letter}` : `${l.letter} прибрано`, action: 'Скасувати', undo: { kind: 'discard', ...prev }, ms: 5000 });
  }

  // Повертає відкинуте оголошення в чергу
  function restore(key) {
    setDiscarded(discarded.filter((k) => k !== key));
    const l = listings.find((x) => x.key === key);
    showToast({ type: 'success', text: `${l.letter} повернуто в чергу`, ms: 2500 });
  }

  const allIssues = useMemo(() => active.flatMap((l) =>
    ROWS.filter((r) => l.fields[r.key]?.status).map((r) => ({ id: l.key + ':' + r.key, key: l.key, letter: l.letter, row: r.label, ...l.fields[r.key] }))
  ), [listings, inCmp, discarded]);
  const pairKeys = useMemo(() => new Set(visible.map((l) => l.key)), [visible]);
  const pairIssues = useMemo(() => allIssues.filter((q) => pairKeys.has(q.key)), [allIssues, pairKeys]);
  const pairChosenQs = pairIssues.filter((q) => !excluded.has(q.id));
  const issues = qScope === 'candidate' && candidate
    ? allIssues.filter((q) => q.key === candidate)
    : qScope === 'pair' ? pairIssues : allIssues;
  const chosenQs = issues.filter((q) => !excluded.has(q.id));

  function toggleQuestion(id) {
    setExcluded((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
    setBump((b) => b + 1);
  }

  const verdicts = visible.length === 2 ? Object.fromEntries(ROWS.map((r) => [r.key, verdict(r.key, visible[0], visible[1])])) : {};
  const rows = ROWS.filter((r) => !onlyDiff || visible.length < 2 || verdicts[r.key]?.tone !== 'same');
  const score = { a: Object.values(verdicts).filter((v) => v.winner === 0 && !v.unclear).length, b: Object.values(verdicts).filter((v) => v.winner === 1 && !v.unclear).length, q: Object.values(verdicts).filter((v) => v.unclear).length };

  // ---------- Питання ----------
  const formatListingQs = (l, list) => {
    const qs = list.filter((q) => q.letter === l.letter);
    if (!qs.length) return null;
    return `${l.title} (${l.host}):\n` + qs.map((q, i) => `${i + 1}. ${q.question}`).join('\n');
  };
  const questionText = (onlyListing = null) => {
    const src = onlyListing ? [onlyListing] : active;
    return src.map((l) => formatListingQs(l, chosenQs)).filter(Boolean).join('\n\n');
  };

  async function copyQuestions(onlyListing = null) {
    const text = questionText(onlyListing);
    const count = onlyListing ? chosenQs.filter((q) => q.letter === onlyListing.letter).length : chosenQs.length;
    try {
      if (!navigator.clipboard) throw new Error('no clipboard');
      await navigator.clipboard.writeText(text);
      setCopyFallback(null);
      showToast({ type: 'success', text: onlyListing ? `Скопійовано для ${onlyListing.letter} (${count})` : `Скопійовано питань: ${count}` });
    } catch {
      setCopyFallback(text);
      showToast({ type: 'error', text: 'Не вдалося скопіювати', action: 'Повторити', retry: true, ms: 6000 });
    }
  }

  // ---------- Вибір кандидата ----------
  function confirmCandidate() {
    if (chooseIdx == null) return;
    const prev = candidate;
    setCandidate(active[chooseIdx].key);
    setSheet(null);
    setScreen('done');
    showToast({ type: 'success', text: `Кандидата ${active[chooseIdx].letter} обрано`, action: 'Скасувати', undo: { kind: 'candidate', prev } });
  }

  // ---------- Рендер ----------
  const settingsBtn = (
    <button className="icon-btn" onClick={() => setSheet({ kind: 'settings' })} aria-label="Налаштування"><Icon name="settings" size={22} /></button>
  );

  let body, footer, bar;

  const stepOk = (n) => n === 1 || (n === 2 ? listings.length > 0 : active.length >= 2);
  const stepNav = (n) => {
    if (n === 1) go('add'); else if (n === 2) go('home'); else if (n === 3) go('compare');
    else if (candidate && screen !== 'compare') go('done');
    else { const ci = active.findIndex((l) => l.key === candidate); go('compare'); setChooseIdx(ci >= 0 ? ci : null); setSheet({ kind: 'choose' }); }
  };
  const steps = (n) => <Stepper current={n} onStep={stepNav} enabled={stepOk} />;
  if (screen === 'home') {
    bar = <AppBar title="SmartCompare" right={settingsBtn} />;
    if (!listings.length) {
      body = (
        <div className="empty">
          <div className="empty-ic"><Icon name="list" size={28} stroke={1.75} /></div>
          <h2 className="t-h2">Порівняйте оголошення</h2>
          <p className="t-body muted">Вставляйте посилання з OLX чи Prom, скільки завгодно. Ми покажемо їх по два поруч, зведемо дані в таблицю і підкажемо, що уточнити в продавця.</p>
          <Button onClick={() => go('add')}><Icon name="plus" size={18} /> Додати оголошення</Button>
        </div>
      );
    } else {
      body = (
        <div className="stack">
          {steps(2)}
          <div className="section-head">
            <h2 className="t-h2">Ваші оголошення</h2>
            <span className="t-caption muted">Додано: {listings.length}</span>
          </div>
          {otherModel.length > 0 && (
            <Alert>У картці {otherModel.map((l) => l.letter).join(', ')} інша модель ({otherModel[0].model}), порівняння з {BASE_MODEL} буде неповним</Alert>
          )}
          {listings.map((l) => (
            <ListingCard key={l.key} l={l} letter={l.letter} hideTag inCompare={inCmp.has(l.key) && !discarded.includes(l.key)}
              isDiscarded={inCmp.has(l.key) && discarded.includes(l.key)}
              onToggleCompare={() => (discarded.includes(l.key) ? restore(l.key) : toggleCompare(l.key))} onRemove={() => removeListing(l.key)} />
          ))}
          {listings.length < 2 && <p className="t-body-s muted list-hint">Додайте ще одне оголошення, щоб порівняти</p>}
          {listings.length >= 2 && active.length < 2 && <p className="t-body-s muted list-hint">Позначте щонайменше два оголошення «Додати до порівняння»</p>}
        </div>
      );
      footer = (
        <>
          <div className="foot-row">
          <Button type="secondary" onClick={() => go('add')}><Icon name="plus" size={18} /> Додати ще</Button>
          <Button disabled={active.length < 2} onClick={() => go('compare')}>Порівняти ({active.length})</Button>
          </div>
        </>
      );
    }
  }

  if (screen === 'add') {
    const shownErr = error || (live && !live.ok ? live : null);
    const state = loading ? 'disabled' : shownErr ? 'error' : live?.ok ? 'valid' : focused ? 'focus' : url ? 'filled' : 'default';
    bar = <AppBar title="Нове оголошення" onBack={() => go('home')} right={settingsBtn} />;
    body = (
      <form className="stack" onSubmit={submit} noValidate>
        {steps(1)}
        {waitingL && (
          <div className="wait-card">
            <p className="t-body-s"><b>Лишився {waitingL.letter}</b> ({waitingL.city}, {waitingL.fields.price.value}). Додайте наступне оголошення, і порівняння продовжиться з ним.</p>
            <Button type="secondary" size="m" onClick={() => { setChooseIdx(null); setCandidate(waitingL.key); setWaiting(null); go('done'); showToast({ type: 'success', text: `Кандидата ${waitingL.letter} обрано` }); }}>
              <Icon name="check" size={16} /> Обрати {waitingL.letter} кандидатом
            </Button>
          </div>
        )}
        <div className={`field field-${state}`}>
          <label htmlFor="url" className="t-body-s field-label">Посилання на оголошення</label>
          <input id="url" ref={inputRef} className="t-body field-input" type="text" inputMode="url" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="go"
            placeholder="Вставте посилання з OLX або Prom" value={url} disabled={loading}
            onChange={(e) => { setUrl(e.target.value); if (error) setError(null); if (loadError) setLoadError(null); }}
            onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
            aria-invalid={!!shownErr} aria-describedby="url-help" maxLength={2000} />
          {shownErr
            ? <p id="url-help" className="t-caption field-help is-error" role="alert"><Icon name="error" size={12} /> {shownErr.message}</p>
            : live?.ok
              ? <p id="url-help" className="t-caption field-help is-ok" aria-live="polite"><Icon name="check" size={12} /> Посилання з {live.host.includes('prom') ? 'Prom' : 'OLX'}, можна додавати</p>
              : <p id="url-help" className="t-caption field-help">Підтримуємо OLX і Prom</p>}
        </div>
        {loadError && (
          <Alert type="error" action={<button type="button" className="link-btn t-body-s" onClick={submit}>Спробувати ще раз</button>}>
            {loadError}.{' '}
          </Alert>
        )}
        {loading && (
          <div className="skeleton" aria-label="Завантажуємо оголошення">
            <div className="sk-row"><span className="sk sk-title" /><span className="sk sk-price" /></div>
            <span className="sk sk-line" />
            <div className="sk-row"><span className="sk sk-badge" /><span className="sk sk-badge" /></div>
            <span className="sk sk-block" />
          </div>
        )}
        <div className="samples">
          <p className="t-caption muted">Немає посилання під рукою? Вставте приклад або додайте всі одразу</p>
          <Button type="secondary" size="m" disabled={loading} onClick={addAllSamples}><Icon name="plus" size={16} /> Додати всі приклади ({ALL_SAMPLE_URLS.length})</Button>
          <div className="chips">
            {[...SAMPLE_LIST.map((x) => [x.label, x.url]), ['Ще одне з OLX', () => `https://www.olx.ua/d/uk/obyavlenie/iphone-13-128-ID${Math.random().toString(36).slice(2, 7)}.html`]].map(([t, u]) => (
              <Chip key={t} type="button" disabled={loading} onClick={() => { setUrl(typeof u === 'function' ? u() : u); setError(null); setLoadError(null); }}>{t}</Chip>
            ))}
          </div>
        </div>
        <button type="submit" hidden />
      </form>
    );
    footer = <Button loading={loading} onClick={submit}>Додати до порівняння</Button>;
  }

  if (screen === 'compare') {
    bar = <AppBar title={`Порівняння (${active.length})`} onBack={() => go('home')} right={settingsBtn} />;
    if (active.length < 2) {
      body = (
        <div className="empty">
          <h2 className="t-h2">Замало оголошень</h2>
          <p className="t-body muted">Для порівняння потрібно щонайменше два. Позначте їх у списку.</p>
          <Button onClick={() => go('home')}>До списку оголошень</Button>
        </div>
      );
    } else {
      const [pa, pb] = visible;
      // Підказка: одна найважливіша наступна дія саме для цієї пари, або нічого
      const money = (n) => n.toLocaleString('uk-UA').replace(/\u00a0/g, ' ') + ' ₴';
      const hint = (() => {
        const find = (st) => { for (const r of ROWS) for (const l of visible) { const f = l.fields[r.key]; if (f?.status === st) return { l, r, f }; } return null; };
        const m = find('mismatch'); if (m) return { text: <><b>{m.l.letter} · {m.r.label}:</b> {m.f.detail || m.f.value}. Уточніть до зустрічі.</> };
        const r = find('risk'); if (r) return { text: <><b>{r.l.letter}</b> пропонує перейти в месенджер. Пишіть лише в чаті сайту й не передплачуйте.</> };
        const [lo, hi] = pa.price <= pb.price ? [pa, pb] : [pb, pa];
        const pct = Math.round((hi.price - lo.price) / hi.price * 100);
        if (pct >= 15) return { text: <><b>{lo.letter}</b> дешевше на {money(hi.price - lo.price)} (−{pct} %). Така знижка буває в крадених чи заблокованих телефонах: попросіть фото IMEI і чек.</> };
        const ms = find('missing'); if (ms) return { text: <><b>{ms.l.letter}</b> не вказав поле «{ms.r.label}». Спитайте до зустрічі.</> };
        return null;
      })();
      body = (
        <div className="stack">
          {steps(3)}
          <div className="duels" role="group" aria-label="Пара в таблиці. Кнопка ↻ або змах картки вгору замінює оголошення наступним із черги">
            {visible.map((l) => (
              <DuelCard key={l.key} l={l} chosen={candidate === l.key} nextLetter={queue[0]?.letter}
                onReplace={() => discard(l.key)} onOpenPhoto={(i) => setPhoto({ key: l.key, index: i })} />
            ))}
          </div>
          <p className="t-caption muted queue-line" aria-live="polite">
            {queue.length
              ? <>Далі в черзі: <b>{queue.map((l) => l.letter).join(', ')}</b> (кнопка на картці або змах угору).</>
              : <>Черга порожня.</>}
            {' '}<button className="link-btn" onClick={() => go('add')}>+ Додати в чергу</button>
          </p>
          {hint && <Hint>{hint.text}</Hint>}
          <Segmented value={onlyDiff ? 'diff' : 'all'} onChange={(v) => setOnlyDiff(v === 'diff')} label="Які параметри показати" options={[['all', 'Всі параметри'], ['diff', 'Тільки відмінності']]} />
          {visible.some((l) => l.model !== BASE_MODEL) && (
            <Alert>У картці {visible.filter((l) => l.model !== BASE_MODEL).map((l) => l.letter).join(', ')} інша модель, порівняння неповне</Alert>
          )}
          <Accordion title="Основні параметри" open={!!openGroups.main} onToggle={() => toggleGroup('main')}>
          <div className="score" role="group" aria-label="Підсумок по параметрах">
            <div className="score-tile"><b className="t-h2">{score.a}</b><span className="t-caption">краще в {visible[0].letter}</span></div>
            <div className={`score-tile ${score.q ? 'is-warn' : ''}`}><b className="t-h2">{score.q}</b><span className="t-caption">уточнити</span></div>
            <div className="score-tile"><b className="t-h2">{score.b}</b><span className="t-caption">краще в {visible[1].letter}</span></div>
          </div>
          {pairIssues.length > 0 && <p className="t-caption muted table-tap-hint">Натисніть на позначку з прогалиною, щоб прочитати пояснення</p>}
          <div className="vrows" role="table" aria-label="Порівняння оголошень">
            {rows.map((r) => {
              const v = verdicts[r.key];
              return (
                <div className="vrow" role="row" key={r.key}>
                  <div className="vrow-head">
                    <span className="t-caption muted label-ic" role="rowheader"><Icon name={r.icon} size={12} />{r.label}</span>
                    <span className={`t-caption vrow-verdict tone-${v.tone}`}>{v.text}</span>
                  </div>
                  <div className="vrow-vals">
                    {visible.map((l, i) => {
                      const f = l.fields[r.key];
                      const qid = l.key + ':' + r.key;
                      const kind = f.status === 'mismatch' ? 'mismatch' : f.status === 'missing' ? 'missing' : f.status === 'risk' ? 'risk' : (v.winner === i && !v.unclear) ? 'better' : 'neutral';
                      const open = () => setSheet({ kind: 'issue', qid, letter: l.letter, row: r.label, ...f });
                      const Tag = f.status ? 'button' : 'span';
                      return (
                        <Tag key={l.key} role="cell" className={`vbox vbox-${kind} ${i === 1 ? 'is-right' : ''}`} {...(f.status ? { onClick: open, type: 'button', 'aria-label': `${l.letter}: ${f.value}. Пояснення` } : {})}>
                          {kind === 'mismatch' && <Icon name="mismatch" size={14} />}
                          {kind === 'missing' && <Icon name="missing" size={14} />}
                          {kind === 'risk' && <Icon name="risk" size={14} />}
                          <span>{kind === 'mismatch' ? shortMismatch(f.value) : kind === 'missing' ? 'не вказано' : f.value}</span>
                          {f.status && <Icon name="chevronRight" size={14} className="vbox-chev" />}
                        </Tag>
                      );
                    })}
                  </div>
                  {(v.note || visible.some((l) => l.fields[r.key]?.detail)) && (
                    <p className="t-caption muted vrow-note">{v.note || visible.map((l) => l.fields[r.key]?.detail && `${l.letter}: ${l.fields[r.key].detail}`).filter(Boolean).join(' · ')}</p>
                  )}
                </div>
              );
            })}
            {onlyDiff && rows.length === 0 && <p className="t-body-s muted table-empty">Усі параметри цих оголошень збігаються</p>}
          </div>
          </Accordion>
          <Accordion title="Продавці" open={openGroups.seller !== false} onToggle={() => setOpenGroups((g) => ({ ...g, seller: g.seller === false }))}>
            <div className="sellers">{visible.map((l) => <SellerCard key={l.key} l={l} />)}</div>
            <div className="table seller-table" role="table" aria-label="Продавці">
              {[['На сайті', (s) => s.since], ['Продано', (s) => `${s.sold} товарів`], ['Телефон підтверджено', (s) => (s.phone ? 'так' : 'не вказано')]].map(([label, get]) => (
                <div className="tr" role="row" key={label}>
                  <span className="td td-label t-caption" role="rowheader">{label}</span>
                  {visible.map((l) => <span key={l.key} role="cell" className={`td t-body-s ${label === 'Телефон підтверджено' && !l.seller?.phone ? 'cell-missing' : ''}`}>{l.seller ? get(l.seller) : '—'}</span>)}
                </div>
              ))}
            </div>
            {visible.filter((l) => l.seller && !l.seller.verified && l.seller.reviews < 10).map((l) => (
              <Alert key={l.key}><b>Продавець {l.letter} новий і має мало відгуків.</b> Не передплачуйте. Оберіть оплату при отриманні або зустріч, щоб перевірити телефон на місці.</Alert>
            ))}
          </Accordion>
          {gone.length > 0 && (
            <Accordion title={`Відкинуті (${gone.length})`} open={!!openGroups.gone} onToggle={() => toggleGroup('gone')}>
              <ul className="gone-list">
                {gone.map((l) => (
                  <li key={l.key} className="gone-item">
                    <span className="letter sm">{String(l.letter).replace("№", "")}</span>
                    <span className="t-body-s gone-text">{l.title}, {l.fields.price.value}</span>
                    <button className="link-btn t-body-s" onClick={() => restore(l.key)} aria-label={`Повернути оголошення ${l.letter} в чергу`}>Повернути</button>
                  </li>
                ))}
              </ul>
            </Accordion>
          )}
          <Accordion title="Що означають позначки?" open={!!openGroups.faq} onToggle={() => toggleGroup('faq')}>
            <div className="faq">
              <p className="t-body-s"><Badge type="mismatch">Розбіжність</Badge> дані в оголошенні суперечать одне одному.</p>
              <p className="t-body-s"><Badge type="missing">Не вказано</Badge> продавець не написав цей параметр.</p>
              <p className="t-body-s"><Badge type="risk">Месенджер</Badge> продавець кличе поза сайт, де не діє захист покупця.</p>
              <p className="t-caption muted">Натисніть на позначку в таблиці, щоб побачити пояснення й додати питання продавцю.</p>
            </div>
          </Accordion>
        </div>
      );
      footer = (
        <>
          <div className="action-bar">
            <Button type="secondary" onClick={() => { setQScope('pair'); setQBack('compare'); go('questions'); }}>Що уточнити <span key={bump} className="count">{pairChosenQs.length}</span></Button>
            <Button onClick={() => { const ci = active.findIndex((l) => l.key === candidate); setChooseIdx(ci >= 0 ? ci : null); setSheet({ kind: 'choose' }); }}>Обрати кандидата</Button>
          </div>
        </>
      );
    }
  }

  if (screen === 'questions') {
    bar = <AppBar title="Що уточнити" onBack={() => go(qBack)} right={settingsBtn} />;
    const hasQueueExtras = qScope !== 'candidate' && allIssues.length > pairIssues.length;
    if (!issues.length) {
      body = (
        <div className="empty">
          <div className="empty-ic ok"><Icon name="success" size={28} stroke={1.75} /></div>
          <h2 className="t-h2">Зауважень не знайдено</h2>
          <p className="t-body muted">Це не гарантія чесності продавця. Перед оплатою перевірте телефон наживо.</p>
          {hasQueueExtras && <Button onClick={() => setQScope('all')}>Показати питання з черги ({allIssues.length})</Button>}
          <Button type="secondary" onClick={() => go(qBack)}>Повернутися</Button>
        </div>
      );
    } else {
      const groupedListings = listings.filter((l) => issues.some((q) => q.letter === l.letter));
      body = (
        <div className="stack">
          {hasQueueExtras && (
            <Segmented value={qScope === 'all' ? 'all' : 'pair'} onChange={(v) => setQScope(v)} label="Чиї питання показати"
              options={[['pair', `Поточна пара (${pairIssues.length})`], ['all', `Усі в черзі (${allIssues.length})`]]} />
          )}
          <p className="t-body-s muted">Питання складено з прогалин в оголошеннях. Зніміть позначку з тих, що не потрібні.</p>
          {groupedListings.map((l) => {
            const lChosen = chosenQs.filter((q) => q.letter === l.letter).length;
            return (
              <section key={l.key} className="q-group">
                <div className="q-head-row">
                  <h3 className="t-caption muted q-head">Оголошення {l.letter} · {l.title}</h3>
                  <button type="button" className="q-copy-one t-caption" disabled={!lChosen} onClick={() => copyQuestions(l)}>
                    <Icon name="copy" size={12} /> Скопіювати ({lChosen})
                  </button>
                </div>
                {issues.filter((q) => q.letter === l.letter).map((q) => (
                  <label key={q.id} className={`q ${excluded.has(q.id) ? 'is-off' : ''}`}>
                    <input type="checkbox" checked={!excluded.has(q.id)} onChange={() => toggleQuestion(q.id)} />
                    <span className="q-box" aria-hidden="true"><Icon name="check" size={14} /></span>
                    <span className="q-text">
                      <Badge type={q.status}>{statusLabel[q.status]} · {q.row}</Badge>
                      <span className="t-body-s">{q.question}</span>
                    </span>
                  </label>
                ))}
              </section>
            );
          })}
          {copyFallback && (
            <div className="fallback">
              <p className="t-caption muted">Браузер не дав доступ до буфера. Виділіть текст і скопіюйте вручну:</p>
              <textarea className="t-body-s" readOnly value={copyFallback} onFocus={(e) => e.target.select()} rows={6} />
            </div>
          )}
        </div>
      );
      footer = (
        <>
          <Button disabled={!chosenQs.length} onClick={() => copyQuestions()}><Icon name="copy" size={18} /> Скопіювати всі ({chosenQs.length})</Button>
          {!chosenQs.length && <p className="t-caption muted center">Позначте хоча б одне питання</p>}
        </>
      );
    }
  }

  if (screen === 'done') {
    const c = listings.find((l) => l.key === candidate);
    bar = <AppBar title="Кандидат" onBack={() => go('compare')} right={settingsBtn} />;
    body = !c ? (
      <div className="empty"><h2 className="t-h2">Кандидата не обрано</h2>
        <Button onClick={() => go('compare')}>До порівняння</Button></div>
    ) : (
      <div className="stack">
        {steps(4)}
        <h2 className="t-h2">Ви обрали оголошення {c.letter}</h2>
        <ListingCard l={c} letter={c.letter} selected />
        {Object.values(c.fields).some((f) => f.status) && (
          <Alert>В оголошенні є невирішені питання. Уточніть їх у продавця до зустрічі</Alert>
        )}
        <section className="checklist">
          <h3 className="t-body-strong">Перед оплатою</h3>
          <ul className="t-body-s">
            <li>Перевірте IMEI в налаштуваннях і на коробці</li>
            <li>Подивіться стан акумулятора в «Параметри → Акумулятор»</li>
            <li>Оплачуйте через безпечну доставку на сайті</li>
          </ul>
        </section>
      </div>
    );
    footer = (
      <>
        {c && Object.values(c.fields).some((f) => f.status) && <Button type="secondary" onClick={() => { setQScope('candidate'); setQBack('done'); go('questions'); }}>Що уточнити у {c.letter}</Button>}
        <Button type="secondary" onClick={() => go('compare')}>Повернутися до порівняння</Button>
      </>
    );
  }

  return (
    <div className="app" data-mode={mode} data-ts={ts} ref={appRef}>
      {bar}
      <main className="app-body" ref={bodyRef} key={screen}>{body}</main>
      <div className="foot-wrap">
        <Toast toast={toast} onAction={onToastAction} />
        {footer && <footer className="app-foot">{footer}</footer>}
      </div>

      <Lightbox l={photo ? listings.find((x) => x.key === photo.key) : null} index={photo?.index} onClose={() => setPhoto(null)} />

      <Sheet open={sheet?.kind === 'issue'} onClose={() => setSheet(null)} title={sheet ? `${sheet.row} · оголошення ${sheet.letter}` : ''}>
        {sheet?.kind === 'issue' && (
          <div className="stack">
            <Badge type={sheet.status}>{statusLabel[sheet.status]}</Badge>
            <p className="t-body">{sheet.note}</p>
            <div className="quote t-body-s"><span className="t-caption muted">Питання продавцю</span>{sheet.question}</div>
            {excluded.has(sheet.qid)
              ? <Button onClick={() => { toggleQuestion(sheet.qid); setSheet(null); showToast({ type: 'success', text: 'Питання додано', ms: 2000 }); }}>Додати в питання</Button>
              : <Button type="secondary" onClick={() => { toggleQuestion(sheet.qid); setSheet(null); showToast({ type: 'success', text: 'Питання прибрано', ms: 2000 }); }}>Прибрати з питань</Button>}
          </div>
        )}
      </Sheet>

      <Sheet open={sheet?.kind === 'choose'} onClose={() => setSheet(null)} title="Обрати кандидата">
        {sheet?.kind === 'choose' && (
          <div className="stack">
            <p className="t-body-s muted">Оберіть оголошення, з яким продовжите. Рішення можна змінити.</p>
            <div className="stack" role="radiogroup" aria-label="Оголошення">
              {active.map((l, i) => (
                <ListingCard key={l.key} l={l} letter={l.letter} selected={chooseIdx === i} hideTag onSelect={() => setChooseIdx(i)} />
              ))}
            </div>
            <Button disabled={chooseIdx == null || !active[chooseIdx]} onClick={confirmCandidate}>{chooseIdx == null || !active[chooseIdx] ? 'Оберіть оголошення' : `Обрати ${active[chooseIdx].letter}`}</Button>
          </div>
        )}
      </Sheet>

      <Sheet open={sheet?.kind === 'settings'} onClose={() => setSheet(null)} title="Налаштування">
        {sheet?.kind === 'settings' && (
          <div className="stack">
            <Toggle label="Темна тема" checked={mode === 'dark'} onChange={(on) => setMode(on ? 'dark' : 'light')} />
            <div className="ts-label">
              <span className="t-body-s" id="ts-title">Розмір тексту</span>
              <Segmented label="Розмір тексту" value={ts} onChange={setTs} options={[['1', '100 %'], ['1.15', '115 %'], ['1.3', '130 %']]} />
              <p className="t-caption ts-preview">Так виглядатиме текст у таблиці й підказках.</p>
            </div>
            <Button type="secondary" onClick={() => { setSheet(null); onReset(); }}>Почати спочатку</Button>
          </div>
        )}
      </Sheet>
    </div>
  );
}
