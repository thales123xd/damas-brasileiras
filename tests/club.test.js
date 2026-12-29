'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Club = require('../lib/club.js');

test('clube: ELO começa em 1200, é zero-sum e favorito ganha menos', function () {
  assert.equal(Club.START_RATING, 1200);
  const empate = Club.eloDelta(1200, 1200, 0.5, 50);
  assert.equal(empate, 0);
  const favorito = Club.eloDelta(1600, 1200, 1, 50);
  const zebra = Club.eloDelta(1200, 1600, 1, 50);
  assert.ok(favorito > 0 && favorito < 20, 'favorito ganha pouco: ' + favorito);
  assert.ok(zebra > 25, 'azarão ganha bastante: ' + zebra);
  assert.equal(Club.eloDelta(1200, 1200, 1, 50), -Club.eloDelta(1200, 1200, 0, 50));
  assert.equal(Club.eloDelta(1500, 1500, 1, 2), 20, 'K=40 nas primeiras 10 partidas');
  assert.equal(Club.eloDelta(1900, 1900, 1, 40), 10, 'K=20 acima de 1800');
  assert.equal(Club.eloDelta(100, 1200, 0, 40), 0, 'não cai abaixo do piso');
  assert.equal(Club.winRate(0, 0), 0);
  assert.equal(Club.winRate(3, 4), 75);
  assert.equal(Club.winRate(1, 3), 33.3);
});

test('clube: partida entre duas contas atualiza ELO, estatísticas, sequência e histórico', function () {
  const accounts = { users: {}, sessions: {} };
  Club.ensureAccountsData(accounts, Date.UTC(2026, 0, 10));
  accounts.users.ana = Club.ensureUser({ nickname: 'Ana', createdAt: 1 });
  accounts.users.beto = Club.ensureUser({ nickname: 'Beto', createdAt: 1 });
  const r1 = Club.recordOnlineGame(accounts, {
    wKey: 'ana', bKey: 'beto', winner: 1, reason: 'desistencia', moves: 12, timeControl: 300, at: Date.UTC(2026, 0, 10)
  });
  assert.equal(r1.rated, true);
  assert.equal(accounts.users.ana.rating + accounts.users.beto.rating, 2400);
  assert.ok(accounts.users.ana.rating > 1200);
  assert.equal(accounts.users.ana.stats.games, 1);
  assert.equal(accounts.users.ana.stats.wins, 1);
  assert.equal(accounts.users.ana.stats.currentStreak, 1);
  assert.equal(accounts.users.beto.stats.losses, 1);
  assert.equal(accounts.users.ana.history.length, 1);
  assert.equal(accounts.users.ana.history[0].opponent, 'Beto');
  assert.equal(accounts.users.ana.history[0].result, 'win');
  assert.equal(accounts.users.ana.history[0].ratingChange, r1.changes.w.delta);
  assert.equal(accounts.users.beto.history[0].opponent, 'Ana');
  assert.equal(accounts.users.beto.history[0].result, 'loss');
  assert.equal(accounts.users.ana.seasonStats['2026-01'].points, 3);
  assert.equal(accounts.users.beto.seasonStats['2026-01'].points, 0);

  // empate dá 1 ponto e zera sequência; derrota também
  Club.recordOnlineGame(accounts, {
    wKey: 'ana', bKey: 'beto', winner: 0, reason: 'acordo', at: Date.UTC(2026, 0, 11)
  });
  assert.equal(accounts.users.ana.stats.draws, 1);
  assert.equal(accounts.users.ana.stats.currentStreak, 0);
  assert.equal(accounts.users.ana.stats.bestStreak, 1);
  assert.equal(accounts.users.ana.seasonStats['2026-01'].points, 4);

  // visitante (sem conta) não altera ELO e só registra o lado com conta
  const before = accounts.users.ana.rating;
  const r2 = Club.recordOnlineGame(accounts, {
    wKey: 'ana', bKey: null, bNick: null, winner: 1, at: Date.UTC(2026, 0, 12)
  });
  assert.equal(r2.rated, false);
  assert.equal(accounts.users.ana.rating, before);
  assert.equal(accounts.users.ana.history[0].rated, false);
  assert.equal(accounts.users.ana.history[0].opponent, 'Visitante');

  const ranking = Club.rankUsers(accounts, new Set(['ana']));
  assert.equal(ranking[0].nickname, 'Ana');
  assert.equal(ranking[0].rank, 1);
  assert.equal(ranking[0].online, true);
  assert.equal(ranking[1].nickname, 'Beto');
});

test('clube: virada de temporada arquiva ranking, coroa campeão e cria honra', function () {
  const accounts = { users: {}, sessions: {} };
  const jan = Date.UTC(2026, 0, 15);
  Club.ensureAccountsData(accounts, jan);
  accounts.users.ana = Club.ensureUser({ nickname: 'Ana', createdAt: 1 });
  accounts.users.beto = Club.ensureUser({ nickname: 'Beto', createdAt: 1 });
  Club.recordOnlineGame(accounts, { wKey: 'ana', bKey: 'beto', winner: 1, at: jan });
  Club.recordOnlineGame(accounts, { wKey: 'beto', bKey: 'ana', winner: -1, at: jan + 1000 });
  const janView = Club.seasonView(accounts, jan);
  assert.equal(janView.current.id, '2026-01');
  assert.equal(janView.current.standings[0].nickname, 'Ana');
  assert.equal(janView.current.standings[0].points, 6);
  assert.equal(janView.past.length, 0);

  // fevereiro: temporada de janeiro é finalizada e arquivada
  const feb = Date.UTC(2026, 1, 3);
  const febView = Club.seasonView(accounts, feb);
  assert.equal(febView.current.id, '2026-02');
  assert.equal(febView.current.standings.length, 0);
  assert.equal(febView.current.name, 'Temporada Fevereiro 2026');
  assert.equal(febView.past.length, 1);
  assert.equal(febView.past[0].id, '2026-01');
  assert.equal(febView.past[0].status, 'finished');
  assert.equal(febView.past[0].champion.nickname, 'Ana');
  assert.ok(accounts.users.ana.honors.some(function (h) { return h.type === 'season' && /Janeiro 2026/.test(h.label); }));

  // temporada nova começa zerada para os jogadores
  Club.recordOnlineGame(accounts, { wKey: 'beto', bKey: 'ana', winner: 1, at: feb });
  assert.equal(accounts.users.beto.seasonStats['2026-02'].points, 3);
  assert.equal(accounts.users.beto.seasonStats['2026-01'].points, 0);
});

test('clube: temporada com id inválido e contadores são normalizados', function () {
  assert.equal(Club.parseSeasonMeta('invalido'), null);
  assert.equal(Club.parseSeasonMeta('2026-13'), null);
  const s = Club.parseSeasonMeta('2026-12');
  assert.equal(s.name, 'Temporada Dezembro 2026');
  assert.equal(s.endsAt, Date.UTC(2027, 0, 1));
  const accounts = { users: { x: { nickname: 'X' } }, sessions: {}, counters: { matches: -4, tournaments: 'abc' } };
  Club.ensureAccountsData(accounts, Date.UTC(2026, 5, 1));
  assert.equal(accounts.counters.matches, 0);
  assert.equal(accounts.counters.tournaments, 0);
  assert.equal(accounts.users.x.rating, 1200);
  assert.equal(accounts.users.x.peakRating, 1200);
});
