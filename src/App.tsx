import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { ROLES_CONFIG, hasPermission } from './config/rolesConfig.ts';
import {
  GAD7_COMMUNITY,
  PHQ9_COMMUNITY,
  evaluateScreening,
  type InstrumentCode,
  type LangCode,
} from './data/screeningInstruments.ts';
import { LANGUAGES, RESPONSE_OPTIONS, UI_TEXT } from './i18n/translations.ts';
import {
  STAFF_PROFILES,
  getVisibleHouseholds,
  getVisibleReferrals,
  getVisibleScreenings,
  getVisibleTasks,
  loadLocalState,
  recordHouseholdOffline,
  recordReferralOffline,
  recordScreeningOffline,
  switchActiveSession,
  triggerNativeSmsFallback,
  updateSupervisorPhoneOffline,
  updateTaskStatusOffline,
  type LocalDbState,
  type LocalSmsAlertRecord,
} from './services/offlineStore.ts';
import { playCompressedOfflineSnippet, stopOfflineAudio } from './services/audioPlayback.ts';
import { pullRoleScopedState, runBatchedSync } from './services/syncEngine.ts';
import {
  fetchUserProfileFromFirestore,
  signInChwWithGoogle,
  signOutChw,
  subscribeAuth,
} from './firebase.ts';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { SupervisorDashboard } from './components/SupervisorDashboard.tsx';
import { SpecialistWorkspace } from './components/SpecialistWorkspace.tsx';
import { ProgramManagerAdmin } from './components/ProgramManagerAdmin.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';

type TabKey = 'screen' | 'households' | 'tasks' | 'referrals' | 'sms' | 'supervisor' | 'specialist' | 'admin';

function defaultTabForRole(role: LocalDbState['activeSession']['role']): TabKey {
  if (role === 'chw') return 'screen';
  if (role === 'supervisor') return 'supervisor';
  if (role === 'specialist') return 'specialist';
  return 'admin';
}

function MainApp() {
  const [lang, setLang] = useState<LangCode>('en');
  const [audioOn, setAudioOn] = useState(false);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [audioEngineNote, setAudioEngineNote] = useState('');
  const [online, setOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : false);
  const [dbState, setDbState] = useState<LocalDbState>(() => loadLocalState());
  const [tab, setTab] = useState<TabKey>(() => defaultTabForRole(loadLocalState().activeSession.role));
  const [syncMsg, setSyncMsg] = useState('');
  const [syncVersion, setSyncVersion] = useState(0);
  const [user, setUser] = useState<User | null>(null);

  const [supPhoneInput, setSupPhoneInput] = useState(() => loadLocalState().supervisorPhone);

  const [hhCode, setHhCode] = useState('');
  const [hhClientCode, setHhClientCode] = useState('');

  const [clientCode, setClientCode] = useState('');
  const [ageBand, setAgeBand] = useState('18-29');
  const [phone, setPhone] = useState('');
  const [instrument, setInstrument] = useState<InstrumentCode>('PHQ9');
  const [answers, setAnswers] = useState<number[]>(Array(9).fill(0));
  const [lastAlert, setLastAlert] = useState<LocalSmsAlertRecord | null>(null);
  const [screenSavedNote, setScreenSavedNote] = useState('');

  const [refClient, setRefClient] = useState('');
  const [refFacility, setRefFacility] = useState('District Health Center');
  const [refUrgency, setRefUrgency] = useState<'ROUTINE' | 'PRIORITY' | 'EMERGENCY'>('ROUTINE');
  const [refReason, setRefReason] = useState<'SUICIDAL_RISK' | 'SEVERE_DISTRESS' | 'MODERATE_DISTRESS'>(
    'MODERATE_DISTRESS'
  );

  const [smsSimInput, setSmsSimInput] = useState('SCR#C104#120110002');
  const [smsSimReply, setSmsSimReply] = useState('');
  const [ussdText, setUssdText] = useState('');
  const [ussdOutput, setUssdOutput] = useState('');

  const t = UI_TEXT[lang];
  const session = dbState.activeSession;
  const roleDef = ROLES_CONFIG[session.role];
  const questions = instrument === 'PHQ9' ? PHQ9_COMMUNITY : GAD7_COMMUNITY;

  useEffect(() => {
    const unsub = subscribeAuth(async (u) => {
      setUser(u);
      if (u) {
        const fsProfile = await fetchUserProfileFromFirestore(u.uid);
        if (fsProfile && fsProfile.active) {
          const next = switchActiveSession(fsProfile);
          setDbState(next);
          setTab(defaultTabForRole(fsProfile.role));
        }
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    const onOnline = () => {
      setOnline(true);
      runBatchedSync()
        .then((r) => {
          setDbState(loadLocalState());
          if (r.uploaded > 0) setSyncVersion((v) => v + 1);
        })
        .catch(() => {});
    };
    const onOffline = () => setOnline(false);

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  function handleRoleSwitch(uid: string) {
    const found = STAFF_PROFILES.find((p) => p.uid === uid);
    if (!found) return;
    stopOfflineAudio();
    const next = switchActiveSession(found);
    setDbState(next);
    setTab(defaultTabForRole(found.role));
    setLastAlert(null);
    setSyncMsg(`Active role: ${ROLES_CONFIG[found.role].label}`);
    if (online) {
      void pullRoleScopedState().then(() => setDbState(loadLocalState()));
    }
  }

  function handlePlayAudio(id: string, spokenText: string) {
    if (playingId === id) {
      stopOfflineAudio();
      setPlayingId(null);
      return;
    }
    setPlayingId(id);
    const status = playCompressedOfflineSnippet(id, spokenText, lang, () => {
      setPlayingId((curr) => (curr === id ? null : curr));
    });
    setAudioEngineNote(
      status.mode === 'snippet+tts'
        ? 'Offline snippet + device voice'
        : 'Offline compressed audio snippet'
    );
  }

  function handleInstrumentChange(next: InstrumentCode) {
    stopOfflineAudio();
    setPlayingId(null);
    setInstrument(next);
    setAnswers(Array(next === 'PHQ9' ? 9 : 7).fill(0));
    setLastAlert(null);
    setScreenSavedNote('');
  }

  function handleAnswer(idx: number, val: number) {
    const copy = [...answers];
    copy[idx] = val;
    setAnswers(copy);
    if (audioOn) {
      const label = RESPONSE_OPTIONS[lang][val];
      handlePlayAudio(`scale${val}`, label);
    }
  }

  function handleSaveHousehold(e: React.FormEvent) {
    e.preventDefault();
    if (!hasPermission(session.role, 'households:manage_own')) return;
    const next = recordHouseholdOffline(hhCode, hhClientCode);
    setDbState(next);
    setHhCode('');
    setHhClientCode('');
  }

  function handleSaveScreening(e: React.FormEvent) {
    e.preventDefault();
    if (!hasPermission(session.role, 'screenings:submit_own')) return;
    if (!clientCode.trim()) return;
    const evaluation = evaluateScreening(instrument, answers);
    const { state, smsAlert } = recordScreeningOffline({
      clientCode: clientCode.trim().toUpperCase(),
      ageBand,
      phone: phone.trim(),
      instrument,
      answers,
      evaluation,
    });
    setDbState(state);
    setLastAlert(smsAlert);
    setScreenSavedNote(
      `${t.savedLocallyMsg} (${instrument}=${evaluation.total}, ${evaluation.severity})`
    );
    if (smsAlert && audioOn) {
      handlePlayAudio('alert_urgent', t.highRiskBanner);
    }
    setClientCode('');
    setPhone('');
    setAnswers(Array(instrument === 'PHQ9' ? 9 : 7).fill(0));
  }

  async function handleManualSync() {
    setSyncMsg('Syncing batch...');
    try {
      const res = await runBatchedSync();
      setDbState(loadLocalState());
      setSyncVersion((v) => v + 1);
      if (!res.ok) {
        setSyncMsg('Offline: records stay queued locally.');
      } else {
        setSyncMsg(
          `Synced ${res.uploaded} records${res.firestoreSynced ? ' (Firestore + Gateway)' : ' (Gateway)'}.`
        );
      }
    } catch {
      setSyncMsg('Sync paused (network error). Data kept safely offline.');
    }
  }

  function handleSaveReferral(e: React.FormEvent) {
    e.preventDefault();
    if (!hasPermission(session.role, 'referrals:initiate')) return;
    if (!refClient.trim()) return;
    const next = recordReferralOffline({
      clientCode: refClient.trim().toUpperCase(),
      facility: refFacility.trim(),
      urgency: refUrgency,
      reason: refReason,
    });
    setDbState(next);
    setRefClient('');
  }

  async function handleTestInboundSms(e: React.FormEvent) {
    e.preventDefault();
    if (!online) {
      setSmsSimReply('Device is offline. Real GSM phones deliver SMS over 2G cellular when signal appears.');
      return;
    }
    const res = await fetch('/api/sms/inbound', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: '+254711000104', text: smsSimInput }),
    });
    const data = (await res.json()) as { reply?: string; matchedChw?: string };
    setSmsSimReply(
      `${data.reply || 'No reply'}${data.matchedChw ? ` [Matched caseload: ${data.matchedChw}]` : ''}`
    );
    await pullRoleScopedState();
    setDbState(loadLocalState());
    setSyncVersion((v) => v + 1);
  }

  async function handleTestUssd(stepText: string) {
    if (!online) {
      setUssdOutput('Device is offline. USSD operates over 2G GSM carrier channel (*384*200#).');
      return;
    }
    const res = await fetch('/api/ussd', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: 'WEB-USSD-TEST',
        phoneNumber: '+254711000104',
        text: stepText,
      }),
    });
    const text = await res.text();
    setUssdOutput(text);
    await pullRoleScopedState();
    setDbState(loadLocalState());
    setSyncVersion((v) => v + 1);
  }

  const visibleHouseholds = getVisibleHouseholds(dbState);
  const visibleScreenings = getVisibleScreenings(dbState);
  const visibleTasks = getVisibleTasks(dbState);
  const visibleReferrals = getVisibleReferrals(dbState);

  const today = new Date().toISOString().slice(0, 10);
  const pendingAlerts = visibleTasks.filter((x) => x.status === 'PENDING' && x.type === 'RISK_ALERT');
  const overdueVisits = visibleTasks.filter(
    (x) => x.status === 'PENDING' && x.type !== 'RISK_ALERT' && x.dueDate < today
  );
  const pendingFollowups = visibleTasks.filter(
    (x) => x.status === 'PENDING' && x.type !== 'RISK_ALERT' && x.dueDate >= today
  );
  const queuedSmsCount = dbState.smsQueue.filter((s) => s.status === 'QUEUED').length;

  // Build strictly role-permitted navigation tabs
  const allowedTabs: Array<[TabKey, string]> = [];
  if (hasPermission(session.role, 'screenings:submit_own')) {
    allowedTabs.push(['screen', t.tabs.screen]);
  }
  if (hasPermission(session.role, 'households:manage_own')) {
    allowedTabs.push(['households', `${t.tabs.households} (${visibleHouseholds.length})`]);
  }
  if (
    hasPermission(session.role, 'tasks:view_own') ||
    hasPermission(session.role, 'tasks:view_supervised')
  ) {
    allowedTabs.push([
      'tasks',
      `${t.tabs.tasks} (${pendingAlerts.length + overdueVisits.length + pendingFollowups.length})`,
    ]);
  }
  if (
    hasPermission(session.role, 'referrals:initiate') ||
    hasPermission(session.role, 'referrals:confirm_pending')
  ) {
    allowedTabs.push(['referrals', `${t.tabs.referrals} (${visibleReferrals.length})`]);
  }
  if (session.role === 'chw' || session.role === 'supervisor') {
    allowedTabs.push(['sms', t.tabs.sms]);
  }
  if (hasPermission(session.role, 'analytics:view_supervised')) {
    allowedTabs.push(['supervisor', t.tabs.supervisor]);
  }
  if (hasPermission(session.role, 'referrals:clinical_close_loop')) {
    allowedTabs.push(['specialist', t.tabs.specialist]);
  }
  if (hasPermission(session.role, 'admin:manage_users')) {
    allowedTabs.push(['admin', t.tabs.admin]);
  }

  return (
    <div className="max-w-2xl mx-auto p-3 text-base text-neutral-950">
      <header className="bg-neutral-950 text-white p-3 mb-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <div>
            <strong>{t.appTitle}</strong> |{' '}
            <span className={online ? 'text-green-300 font-bold' : 'text-amber-300 font-bold'}>
              {online ? t.online : t.offline}
            </span>
          </div>
          <div className="text-xs">
            {t.pendingUploads}: <strong>{dbState.syncQueue.length}</strong> | {t.queuedSms}:{' '}
            <strong>{queuedSmsCount}</strong>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 mt-2">
          <button
            type="button"
            onClick={handleManualSync}
            className="border border-white bg-white text-neutral-950 px-2.5 py-1 text-xs font-bold"
          >
            {t.syncNow}
          </button>
          {session.role === 'chw' && (
            <button
              type="button"
              onClick={() => {
                if (audioOn) stopOfflineAudio();
                setAudioOn(!audioOn);
              }}
              className={`border px-2.5 py-1 text-xs font-bold ${
                audioOn ? 'border-amber-300 bg-amber-300 text-neutral-950' : 'border-white bg-neutral-900 text-white'
              }`}
            >
              {audioOn ? t.audioOn : t.audioOff}
            </button>
          )}
          <select
            aria-label="Language"
            value={lang}
            onChange={(e) => {
              stopOfflineAudio();
              setLang(e.target.value as LangCode);
            }}
            className="border border-white bg-neutral-900 text-white px-2 py-1 text-xs"
          >
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
          <PWAInstallButton label={t.installApp} />
          {online &&
            (user ? (
              <button
                type="button"
                onClick={() => void signOutChw()}
                className="border border-neutral-400 bg-neutral-800 px-2 py-1 text-xs text-white"
              >
                {t.cloudSignOut} ({user.email?.split('@')[0]})
              </button>
            ) : (
              <button
                type="button"
                onClick={async () => {
                  const res = await signInChwWithGoogle();
                  if (res.cancelled) {
                    setSyncMsg('Sign-in cancelled. Continuing in local offline mode.');
                  } else if (res.error) {
                    setSyncMsg(res.error);
                  } else if (res.user) {
                    setSyncMsg(`Signed in as ${res.user.email || 'staff'} for cloud sync.`);
                  }
                }}
                className="border border-neutral-400 bg-neutral-800 px-2 py-1 text-xs text-white"
              >
                {t.cloudSignIn}
              </button>
            ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 mt-2 text-xs border-t border-neutral-700 pt-2">
          <label className="font-bold">Role Session:</label>
          <select
            aria-label="Active Staff Role"
            value={session.uid}
            onChange={(e) => handleRoleSwitch(e.target.value)}
            className="border border-neutral-400 bg-neutral-900 px-2 py-1 text-xs text-white"
          >
            {STAFF_PROFILES.map((p) => (
              <option key={p.uid} value={p.uid}>
                {p.displayName} [{p.role}]
              </option>
            ))}
          </select>
          <span className="text-neutral-300">
            [{roleDef.connectivityMode}]
            {session.role === 'chw' ? ` | Caseload: ${session.chwCode}` : ''}
          </span>
        </div>

        {session.role === 'chw' && (
          <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs">
            <label className="font-bold">Supervisor SMS:</label>
            <input
              value={supPhoneInput}
              onChange={(e) => setSupPhoneInput(e.target.value)}
              onBlur={() => setDbState(updateSupervisorPhoneOffline(supPhoneInput))}
              className="w-32 border border-neutral-500 bg-neutral-900 px-1.5 py-0.5 text-white text-xs"
            />
          </div>
        )}

        {(syncMsg || audioEngineNote) && (
          <div className="mt-1.5 text-xs text-neutral-200">
            {syncMsg} {audioOn && audioEngineNote ? `| Audio: ${audioEngineNote}` : ''}
          </div>
        )}
      </header>

      <nav className="flex flex-wrap gap-1.5 mb-3">
        {allowedTabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`border border-neutral-950 px-3 py-2 text-sm font-bold ${
              tab === key ? 'bg-neutral-950 text-white' : 'bg-neutral-100 text-neutral-950'
            }`}
          >
            {label}
          </button>
        ))}
      </nav>

      {lastAlert && session.role === 'chw' && (
        <div className="border-2 border-red-800 bg-red-50 p-3 mb-3">
          <div className="font-bold text-red-900 text-sm mb-1">{t.highRiskBanner}</div>
          <p className="text-xs font-mono mb-2 break-all">{lastAlert.body}</p>
          <button
            type="button"
            onClick={() => triggerNativeSmsFallback(lastAlert.to, lastAlert.body)}
            className="border border-red-900 bg-red-800 text-white px-3 py-2 text-sm font-bold"
          >
            {t.sendSmsNow}
          </button>
        </div>
      )}

      {tab === 'screen' && hasPermission(session.role, 'screenings:submit_own') && (
        <div className="space-y-3">
          <form onSubmit={handleSaveScreening} className="border border-neutral-800 p-3 space-y-3">
            {screenSavedNote && (
              <div className="border border-neutral-800 bg-neutral-100 p-2 text-xs font-bold">
                {screenSavedNote}
              </div>
            )}

            <div>
              <label className="block font-bold text-sm mb-1">{t.clientCode}</label>
              <input
                value={clientCode}
                onChange={(e) => setClientCode(e.target.value)}
                placeholder="e.g. C-105"
                required
                className="w-full border border-neutral-800 p-2 text-base bg-white"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block font-bold text-sm mb-1">{t.ageBand}</label>
                <select
                  value={ageBand}
                  onChange={(e) => setAgeBand(e.target.value)}
                  className="w-full border border-neutral-800 p-2 text-base bg-white"
                >
                  <option value="15-17">15-17</option>
                  <option value="18-29">18-29</option>
                  <option value="30-49">30-49</option>
                  <option value="50+">50+</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-sm mb-1">{t.instrument}</label>
                <select
                  value={instrument}
                  onChange={(e) => handleInstrumentChange(e.target.value as InstrumentCode)}
                  className="w-full border border-neutral-800 p-2 text-base bg-white"
                >
                  <option value="PHQ9">PHQ-9 (9 items)</option>
                  <option value="GAD7">GAD-7 (7 items)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block font-bold text-sm mb-1">{t.phoneOptional}</label>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+2547..."
                className="w-full border border-neutral-800 p-2 text-base bg-white"
              />
            </div>

            <div className="space-y-2">
              {questions.map((q, idx) => (
                <div
                  key={q.id}
                  className={`border p-2.5 ${
                    q.isRiskItem ? 'border-red-800 bg-red-50' : 'border-neutral-400 bg-white'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="font-bold text-sm">
                      {idx + 1}. {q[lang]}
                    </div>
                    <button
                      type="button"
                      onClick={() => handlePlayAudio(q.id, q[lang])}
                      className={`shrink-0 border px-2 py-1 text-xs font-bold ${
                        playingId === q.id
                          ? 'border-neutral-950 bg-neutral-950 text-white'
                          : 'border-neutral-800 bg-neutral-100 text-neutral-950'
                      }`}
                    >
                      {playingId === q.id ? t.stopAudio : t.playAudio}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {RESPONSE_OPTIONS[lang].map((opt, val) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => handleAnswer(idx, val)}
                        className={`border p-2 text-xs font-bold text-left ${
                          answers[idx] === val
                            ? 'border-neutral-950 bg-neutral-950 text-white'
                            : 'border-neutral-700 bg-neutral-50 text-neutral-950'
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <button
              type="submit"
              className="w-full border border-neutral-950 bg-blue-900 text-white py-3 text-base font-bold"
            >
              {t.saveScreening}
            </button>
          </form>

          {visibleScreenings.length > 0 && (
            <div className="border border-neutral-700 p-3 text-xs space-y-1">
              <div className="font-bold">My Caseload Screenings ({visibleScreenings.length})</div>
              {visibleScreenings.slice(0, 5).map((s) => (
                <div key={s.id} className="border-b border-neutral-300 py-1">
                  <strong>{s.c}</strong> | {s.i}={s.s} ({s.sev}) {s.hr === 1 ? '[HIGH RISK]' : ''}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'households' && hasPermission(session.role, 'households:manage_own') && (
        <div className="space-y-3">
          <form onSubmit={handleSaveHousehold} className="border border-neutral-800 p-3 space-y-2 text-sm">
            <h2 className="font-bold">Register Assigned Household ({session.chwCode})</h2>
            <div className="grid grid-cols-2 gap-2">
              <input
                value={hhCode}
                onChange={(e) => setHhCode(e.target.value)}
                placeholder="Household Code (e.g. HH-103)"
                required
                className="border border-neutral-800 p-2 bg-white"
              />
              <input
                value={hhClientCode}
                onChange={(e) => setHhClientCode(e.target.value)}
                placeholder="Client Code (e.g. C-108)"
                required
                className="border border-neutral-800 p-2 bg-white"
              />
            </div>
            <button
              type="submit"
              className="border border-neutral-950 bg-blue-900 text-white px-3 py-2 text-xs font-bold"
            >
              Save Household Offline
            </button>
          </form>

          <div className="border border-neutral-800 p-3 space-y-2 text-xs">
            <h3 className="font-bold text-sm">My Assigned Households ({visibleHouseholds.length})</h3>
            {visibleHouseholds.map((h) => (
              <div key={h.id} className="border border-neutral-400 p-2">
                <strong>{h.householdCode}</strong> ({h.chwCode}) | Clients: {h.clientCodes.join(', ')}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'tasks' && (
        <div className="space-y-3">
          <section className="border border-red-800 p-3">
            <h2 className="font-bold text-sm text-red-900 mb-2">
              {t.riskAlerts} ({pendingAlerts.length})
            </h2>
            {!pendingAlerts.length && <p className="text-xs text-neutral-700">{t.noItems}</p>}
            <div className="space-y-2">
              {pendingAlerts.map((tsk) => (
                <div key={tsk.id} className="border border-red-700 bg-red-50 p-2 text-sm space-y-1">
                  <div className="flex justify-between items-center gap-2">
                    <div>
                      <strong>{tsk.clientCode}</strong> ({tsk.chwCode}) - {tsk.note} | Stage:{' '}
                      <strong>{tsk.escalationStage}</strong>
                    </div>
                    <button
                      type="button"
                      onClick={() => setDbState(updateTaskStatusOffline(tsk.id, 'DONE'))}
                      className="border border-neutral-950 bg-white px-2.5 py-1 text-xs font-bold"
                    >
                      {t.markDone}
                    </button>
                  </div>
                  {tsk.specialistGuidance && (
                    <div className="bg-white border border-neutral-500 p-1.5 text-xs">
                      <strong>Specialist Guidance:</strong> {tsk.specialistGuidance}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>

          <section className="border border-neutral-800 p-3">
            <h2 className="font-bold text-sm mb-2">
              {t.overdueVisits} ({overdueVisits.length})
            </h2>
            {!overdueVisits.length && <p className="text-xs text-neutral-700">{t.noItems}</p>}
            <div className="space-y-2">
              {overdueVisits.map((tsk) => (
                <div key={tsk.id} className="border border-neutral-500 p-2 text-sm flex justify-between items-center gap-2">
                  <div>
                    <strong>{tsk.clientCode}</strong> ({tsk.chwCode}) [{tsk.type}] - {tsk.note} (Due: {tsk.dueDate})
                  </div>
                  <button
                    type="button"
                    onClick={() => setDbState(updateTaskStatusOffline(tsk.id, 'DONE'))}
                    className="border border-neutral-950 bg-neutral-100 px-2.5 py-1 text-xs font-bold"
                  >
                    {t.markDone}
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section className="border border-neutral-800 p-3">
            <h2 className="font-bold text-sm mb-2">
              {t.pendingFollowups} &amp; USSD Callbacks ({pendingFollowups.length})
            </h2>
            {!pendingFollowups.length && <p className="text-xs text-neutral-700">{t.noItems}</p>}
            <div className="space-y-2">
              {pendingFollowups.map((tsk) => (
                <div key={tsk.id} className="border border-neutral-500 p-2 text-sm flex justify-between items-center gap-2">
                  <div>
                    <strong>{tsk.clientCode}</strong> ({tsk.chwCode}) [{tsk.type}] - {tsk.note} (Due: {tsk.dueDate})
                  </div>
                  <button
                    type="button"
                    onClick={() => setDbState(updateTaskStatusOffline(tsk.id, 'DONE'))}
                    className="border border-neutral-950 bg-neutral-100 px-2.5 py-1 text-xs font-bold"
                  >
                    {t.markDone}
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {tab === 'referrals' && (
        <div className="space-y-3">
          {hasPermission(session.role, 'referrals:initiate') && (
            <form onSubmit={handleSaveReferral} className="border border-neutral-800 p-3 space-y-2">
              <h2 className="font-bold text-sm">{t.addReferral}</h2>
              <div>
                <label className="block font-bold text-xs mb-1">{t.clientCode}</label>
                <input
                  value={refClient}
                  onChange={(e) => setRefClient(e.target.value)}
                  placeholder="e.g. C-105"
                  required
                  className="w-full border border-neutral-800 p-2 text-sm bg-white"
                />
              </div>
              <div>
                <label className="block font-bold text-xs mb-1">{t.facility}</label>
                <input
                  value={refFacility}
                  onChange={(e) => setRefFacility(e.target.value)}
                  required
                  className="w-full border border-neutral-800 p-2 text-sm bg-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-xs mb-1">{t.urgency}</label>
                  <select
                    value={refUrgency}
                    onChange={(e) => setRefUrgency(e.target.value as 'ROUTINE' | 'PRIORITY' | 'EMERGENCY')}
                    className="w-full border border-neutral-800 p-2 text-sm bg-white"
                  >
                    <option value="ROUTINE">ROUTINE (7d)</option>
                    <option value="PRIORITY">PRIORITY (48h)</option>
                    <option value="EMERGENCY">EMERGENCY (Today)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-xs mb-1">{t.reasonCode}</label>
                  <select
                    value={refReason}
                    onChange={(e) =>
                      setRefReason(
                        e.target.value as 'SUICIDAL_RISK' | 'SEVERE_DISTRESS' | 'MODERATE_DISTRESS'
                      )
                    }
                    className="w-full border border-neutral-800 p-2 text-sm bg-white"
                  >
                    <option value="SUICIDAL_RISK">SUICIDAL_RISK</option>
                    <option value="SEVERE_DISTRESS">SEVERE_DISTRESS</option>
                    <option value="MODERATE_DISTRESS">MODERATE_DISTRESS</option>
                  </select>
                </div>
              </div>
              <button
                type="submit"
                className="w-full border border-neutral-950 bg-blue-900 text-white py-2 text-sm font-bold"
              >
                {t.saveReferral}
              </button>
            </form>
          )}

          <div className="space-y-2">
            {visibleReferrals.map((r) => (
              <div key={r.id} className="border border-neutral-700 p-2.5 text-sm space-y-1">
                <div>
                  <strong>{r.clientCode}</strong> ({r.chwId}) -&gt; {r.facility} [{r.urgency}] |{' '}
                  {t.status}: <strong>{r.status}</strong>
                </div>
                {r.supervisorNote && (
                  <div className="text-xs bg-neutral-100 p-1">
                    <strong>Supervisor:</strong> {r.supervisorNote}
                  </div>
                )}
                {(r.specialistOutcome || r.specialistGuidance) && (
                  <div className="text-xs bg-blue-50 border border-blue-800 p-1.5">
                    <strong>Specialist Outcome:</strong> {r.specialistOutcome || 'Reviewed'} |{' '}
                    <strong>Guidance:</strong> {r.specialistGuidance || 'None'}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'sms' && (
        <div className="space-y-3">
          <div className="border border-neutral-800 p-3">
            <h2 className="font-bold text-sm mb-1">Offline SMS Alert Queue ({dbState.smsQueue.length})</h2>
            {!dbState.smsQueue.length && <p className="text-xs text-neutral-700">{t.noItems}</p>}
            <div className="space-y-2 mt-2">
              {dbState.smsQueue.map((s) => (
                <div key={s.id} className="border border-neutral-500 p-2 text-xs">
                  <div className="font-bold">
                    [{s.status}] -&gt; {s.to}
                  </div>
                  <div className="font-mono break-all my-1">{s.body}</div>
                  {s.status === 'QUEUED' && (
                    <button
                      type="button"
                      onClick={() => triggerNativeSmsFallback(s.to, s.body)}
                      className="border border-red-900 bg-red-800 text-white px-2.5 py-1 text-xs font-bold"
                    >
                      {t.sendSmsNow}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="border border-neutral-800 p-3 text-xs space-y-2">
            <h3 className="font-bold text-sm">Patient / Caregiver SMS &amp; USSD Gateway Simulator</h3>
            <p className="text-neutral-700">
              Patient SMS/USSD messages require no patient account and auto-match to the assigned CHW caseload (e.g. +254711000104 / C104 -&gt; CHW-001).
            </p>
            <p className="font-mono bg-neutral-100 p-2">
              PHQ-9: SCR#C104#120110002 | GAD-7: SCR#C104#G#0110210 | Follow-up: FU#C104#OK#14 |
              Referral: REF#C104#HC01#ATT | USSD Callback: 2*1 or 2*2
            </p>
            <form onSubmit={handleTestInboundSms} className="space-y-1.5">
              <label className="block font-bold">Simulate Patient/CHW Inbound SMS (/api/sms/inbound)</label>
              <div className="flex gap-1.5">
                <input
                  value={smsSimInput}
                  onChange={(e) => setSmsSimInput(e.target.value)}
                  className="flex-1 border border-neutral-800 p-1.5 font-mono text-xs"
                />
                <button
                  type="submit"
                  className="border border-neutral-950 bg-neutral-950 text-white px-3 py-1.5 font-bold"
                >
                  Send
                </button>
              </div>
              {smsSimReply && <div className="bg-neutral-100 p-2 font-mono">{smsSimReply}</div>}
            </form>

            <div className="space-y-1.5 pt-2 border-t border-neutral-300">
              <label className="block font-bold">Simulate USSD Session (*384*200# -&gt; /api/ussd)</label>
              <div className="flex gap-1.5">
                <input
                  value={ussdText}
                  onChange={(e) => setUssdText(e.target.value)}
                  placeholder="Empty for root, 2*1 for routine callback, 2*2 for urgent crisis"
                  className="flex-1 border border-neutral-800 p-1.5 font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() => void handleTestUssd(ussdText)}
                  className="border border-neutral-950 bg-neutral-950 text-white px-3 py-1.5 font-bold"
                >
                  Dial
                </button>
              </div>
              {ussdOutput && <pre className="bg-neutral-100 p-2 whitespace-pre-wrap font-mono">{ussdOutput}</pre>}
            </div>
          </div>
        </div>
      )}

      {tab === 'supervisor' && hasPermission(session.role, 'analytics:view_supervised') && (
        <SupervisorDashboard
          online={online}
          syncVersion={syncVersion}
          dbState={dbState}
          onStateChange={setDbState}
        />
      )}

      {tab === 'specialist' && hasPermission(session.role, 'referrals:clinical_close_loop') && (
        <SpecialistWorkspace
          online={online}
          dbState={dbState}
          onStateChange={setDbState}
        />
      )}

      {tab === 'admin' && hasPermission(session.role, 'admin:manage_users') && (
        <ProgramManagerAdmin online={online} dbState={dbState} />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MainApp />
    </ErrorBoundary>
  );
}
