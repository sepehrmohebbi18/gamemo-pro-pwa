import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import { formatToman, generateId, toPersianDigits } from '../utils/persian';
import type { Tournament, TournamentMatch } from '../types/domain';
import { Modal } from '../components/Modal';

export function TournamentsPage() {
  const tournaments = useLiveQuery(() => db.tournaments.orderBy('createdAtMs').reverse().toArray(), []) ?? [];
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [gameTitle, setGameTitle] = useState('FC26/FIFA');
  const [entryFee, setEntryFee] = useState(200000);
  const [prizePool, setPrizePool] = useState(1500000);

  const [newPlayerName, setNewPlayerName] = useState('');
  const [newPlayerMobile, setNewPlayerMobile] = useState('');

  const activeTournament = tournaments.find((t) => t.id === selectedId) ?? tournaments[0] ?? null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const item: Tournament = {
      id: generateId('tour'),
      title: title.trim(),
      gameTitle,
      format: 'KNOCKOUT',
      entryFeeToman: entryFee,
      prizePoolToman: prizePool,
      participants: [],
      matches: [],
      status: 'REGISTERING',
      createdAtMs: Date.now()
    };
    await db.tournaments.put(item);
    setSelectedId(item.id);
    setTitle('');
    setCreateOpen(false);
  };

  const handleAddParticipant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTournament || !newPlayerName.trim()) return;
    const next = [
      ...activeTournament.participants,
      {
        id: generateId('p'),
        name: newPlayerName.trim(),
        mobile: newPlayerMobile.trim(),
        paid: true,
        seed: activeTournament.participants.length + 1
      }
    ];
    await db.tournaments.update(activeTournament.id, { participants: next });
    setNewPlayerName('');
    setNewPlayerMobile('');
  };

  const handleGenerateBracket = async () => {
    if (!activeTournament || activeTournament.participants.length < 2) return;
    const players = [...activeTournament.participants];
    const matches: TournamentMatch[] = [];
    for (let i = 0; i < players.length; i += 2) {
      const p1 = players[i];
      const p2 = players[i + 1] ?? null;
      matches.push({
        matchId: generateId('m'),
        round: 1,
        matchOrder: Math.floor(i / 2) + 1,
        player1Id: p1.id,
        player2Id: p2?.id ?? null,
        score1: 0,
        score2: 0,
        winnerId: p2 ? null : p1.id
      });
    }
    if (matches.length > 1) {
      matches.push({
        matchId: generateId('m'),
        round: 2,
        matchOrder: 1,
        player1Id: null,
        player2Id: null,
        score1: 0,
        score2: 0,
        winnerId: null
      });
    }
    await db.tournaments.update(activeTournament.id, { matches, status: 'LIVE' });
  };

  const handleSetWinner = async (match: TournamentMatch, winnerId: string, s1: number, s2: number) => {
    if (!activeTournament) return;
    const matches = activeTournament.matches.map((m) =>
      m.matchId === match.matchId ? { ...m, score1: s1, score2: s2, winnerId } : m
    );
    // صعود خودکار به راند بعدی در ساختار حذفی ساده
    const nextRoundMatch = matches.find((m) => m.round === match.round + 1);
    if (nextRoundMatch) {
      if (match.matchOrder % 2 === 1) {
        nextRoundMatch.player1Id = winnerId;
      } else {
        nextRoundMatch.player2Id = winnerId;
      }
    }
    const allCompleted = matches.every((m) => m.winnerId !== null);
    await db.tournaments.update(activeTournament.id, {
      matches,
      status: allCompleted ? 'COMPLETED' : 'LIVE'
    });
  };

  const participantName = (id: string | null) =>
    activeTournament?.participants.find((p) => p.id === id)?.name ?? 'در انتظار برنده';

  return (
    <div>
      <div className="page-header">
        <h2 className="page-title">تورنمنت‌ها و لیدربورد</h2>
        <button type="button" className="btn btn-primary" onClick={() => setCreateOpen(true)}>
          + ساخت تورنمنت جدید
        </button>
      </div>

      <div className="tabs-row">
        {tournaments.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`tab-pill ${activeTournament?.id === t.id ? 'active' : ''}`}
            onClick={() => setSelectedId(t.id)}
          >
            {t.title}
          </button>
        ))}
      </div>

      {!activeTournament ? (
        <div className="panel-surface">هنوز تورنمنتی ثبت نشده است.</div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.4fr) minmax(280px, 1fr)', gap: 16 }}>
          <div className="panel-surface" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <h3 style={{ fontSize: 18, fontWeight: 700 }}>{activeTournament.title}</h3>
                <div style={{ fontSize: 13, color: 'var(--text-2)' }}>
                  بازی: {activeTournament.gameTitle} — ورودی:{' '}
                  <span className="num">{formatToman(activeTournament.entryFeeToman)}</span> — جایزه:{' '}
                  <span className="num">{formatToman(activeTournament.prizePoolToman)}</span>
                </div>
              </div>
              {activeTournament.matches.length === 0 && activeTournament.participants.length >= 2 && (
                <button type="button" className="btn btn-primary btn-sm" onClick={handleGenerateBracket}>
                  ساخت خودکار براکت
                </button>
              )}
            </div>

            {activeTournament.matches.length === 0 ? (
              <div className="panel-surface-alt">حداقل ۲ بازیکن اضافه کنید و سپس براکت را بسازید.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {activeTournament.matches.map((m) => (
                  <div key={m.matchId} className="panel-surface-alt">
                    <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 6 }}>
                      دور {toPersianDigits(m.round)} — مسابقه {toPersianDigits(m.matchOrder)}{' '}
                      {m.stationName ? `(${m.stationName})` : ''}
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                      <div style={{ fontWeight: 700 }}>
                        {participantName(m.player1Id)}{' '}
                        <span className="num" style={{ color: 'var(--text-2)' }}>
                          ({toPersianDigits(m.score1)} − {toPersianDigits(m.score2)})
                        </span>{' '}
                        {participantName(m.player2Id)}
                      </div>
                      {!m.winnerId && m.player1Id && m.player2Id ? (
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => handleSetWinner(m, m.player1Id!, 2, 0)}
                          >
                            برد {participantName(m.player1Id)}
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => handleSetWinner(m, m.player2Id!, 0, 2)}
                          >
                            برد {participantName(m.player2Id)}
                          </button>
                        </div>
                      ) : m.winnerId ? (
                        <span className="status-pill st-free">برنده: {participantName(m.winnerId)}</span>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="panel-surface" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <h3 style={{ fontSize: 17, fontWeight: 700 }}>
              شرکت‌کنندگان و رده‌بندی ({toPersianDigits(activeTournament.participants.length)})
            </h3>
            <form onSubmit={handleAddParticipant} style={{ display: 'flex', gap: 8 }}>
              <input
                className="input"
                placeholder="نام بازیکن"
                value={newPlayerName}
                onChange={(e) => setNewPlayerName(e.target.value)}
              />
              <button type="submit" className="btn btn-primary btn-sm">
                افزودن
              </button>
            </form>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {activeTournament.participants.map((p) => {
                const wins = activeTournament.matches.filter((m) => m.winnerId === p.id).length;
                return (
                  <div key={p.id} className="panel-surface-alt" style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>
                      <b className="num">#{toPersianDigits(p.seed)}</b> {p.name}
                    </span>
                    <span className="num" style={{ color: 'var(--ok-text)' }}>
                      {toPersianDigits(wins)} برد
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <Modal open={createOpen} title="ساخت تورنمنت جدید" onClose={() => setCreateOpen(false)}>
        <form onSubmit={handleCreate} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="field">
            <label>عنوان تورنمنت</label>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="مثال: لیگ هفتگی FC 26" />
          </div>
          <div className="form-grid">
            <div className="field">
              <label>بازی</label>
              <select className="select" value={gameTitle} onChange={(e) => setGameTitle(e.target.value)}>
                <option value="FC26/FIFA">FC26 / FIFA</option>
                <option value="eFootball/PES">eFootball / PES</option>
                <option value="Mortal Kombat 1">Mortal Kombat 1</option>
                <option value="Tekken 8">Tekken 8</option>
              </select>
            </div>
            <div className="field">
              <label>ورودی هر نفر (تومان)</label>
              <input className="input num" type="number" step={10000} value={entryFee} onChange={(e) => setEntryFee(Number(e.target.value))} />
            </div>
          </div>
          <div className="field">
            <label>مجموع جایزه (تومان)</label>
            <input className="input num" type="number" step={50000} value={prizePool} onChange={(e) => setPrizePool(Number(e.target.value))} />
          </div>
          <button type="submit" className="btn btn-primary">
            ساخت تورنمنت
          </button>
        </form>
      </Modal>
    </div>
  );
}
