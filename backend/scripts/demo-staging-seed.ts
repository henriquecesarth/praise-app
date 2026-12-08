/**
 * Demo data for the STAGING environment, created only through the public API, so every backend rule applies.
 * It never talks to Firestore, never creates accounts and refuses any host other than the staging API or a
 * loopback emulator stack. The rest of the team are name-only participants, reported as "sem conta".
 *
 *   npx tsx scripts/demo-staging-seed.ts <e-mail do líder> <e-mail do membro>
 *
 * Both accounts must already exist and be listed in PREVIEW_ALLOWED_UIDS. The passwords are typed in the
 * terminal and are not stored. DEMO_API_URL points at a local stack, the only case where the passwords may
 * also come from DEMO_LEADER_PASSWORD and DEMO_MEMBER_PASSWORD.
 */
const STAGING_API = 'https://louvaio-staging-api.vercel.app/api/v1';
const API = process.env.DEMO_API_URL || STAGING_API;
const LOCAL = /^http:\/\/127\.0\.0\.1:\d+\/api\/v1$/.test(API);
const MINISTRY_NAME = 'Louvor — Demonstração';

if (API !== STAGING_API && !LOCAL) {
  throw new Error('Recusado: este script só escreve no staging ou em um ambiente local (127.0.0.1).');
}

const GUESTS = [
  { id: 'sem-conta-marina', name: 'Marina Costa', role: 'Vocal' },
  { id: 'sem-conta-juliana', name: 'Juliana Alves', role: 'Teclado' },
  { id: 'sem-conta-pedro', name: 'Pedro Santos', role: 'Bateria' },
  { id: 'sem-conta-lucas', name: 'Lucas Pereira', role: 'Baixo' },
];

/** Reads a password without echoing it. */
function askPassword(variable: string, label: string): Promise<string> {
  if (LOCAL && process.env[variable]) return Promise.resolve(process.env[variable]!);
  const input = process.stdin;
  if (!input.isTTY) throw new Error('Rode em um terminal interativo para digitar as senhas.');
  return new Promise((resolve) => {
    let value = '';
    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === '\u0003') process.exit(130);
        if (char === '\r' || char === '\n') {
          input.off('data', onData);
          input.setRawMode(false);
          input.pause();
          process.stdout.write('\n');
          return resolve(value);
        }
        value = char === '\b' || char === '\u007f' ? value.slice(0, -1) : value + char;
      }
    };
    process.stdout.write(`${label}: `);
    input.setEncoding('utf8');
    input.setRawMode(true);
    input.on('data', onData);
    input.resume();
  });
}

async function call<T = any>(method: string, path: string, token?: string, body?: unknown): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload: any = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    // Only the status and the API's own message: never the request, which may hold a password.
    throw new Error(`${method} ${path} → ${response.status}: ${payload?.error?.message ?? 'sem detalhe'}`);
  }
  return payload as T;
}

const login = (email: string, password: string) =>
  call<{ token: string; user: { id: string; name: string } }>('POST', '/auth/login', undefined, { email, password });

const day = (offset: number) => {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

async function createData(leaderEmail: string, memberEmail: string) {
  // Both log in before anything is written, so a missing allowlist entry fails early.
  const leader = await login(leaderEmail, await askPassword('DEMO_LEADER_PASSWORD', `Senha de ${leaderEmail}`));
  const member = await login(memberEmail, await askPassword('DEMO_MEMBER_PASSWORD', `Senha de ${memberEmail}`));

  const existing = await call<Array<{ name: string }>>('GET', '/ministries/my-ministries', leader.token);
  if (existing.some((m) => m.name === MINISTRY_NAME)) {
    throw new Error(`O ministério "${MINISTRY_NAME}" já existe para esta conta. Exclua-o antes de semear de novo.`);
  }
  const ministry = await call('POST', '/ministries', leader.token, { name: MINISTRY_NAME });
  const base = `/ministries/${ministry.id}`;
  const invite = await call('POST', `${base}/invites`, leader.token, { expiresInDays: 7 });
  await call('POST', '/ministries/join', member.token, { code: invite.code });

  // A new ministry already has default classifications: reuse them instead of duplicating names.
  const defaults = await call<Array<{ id: string; name: string }>>('GET', `${base}/classifications`, leader.token);
  const classification = async (name: string) =>
    defaults.find((c) => c.name === name)?.id ??
    ((await call('POST', `${base}/classifications`, leader.token, { name })).id as string);
  const adoracao = await classification('Adoração');
  const celebracao = await classification('Celebração');

  const artist = async (name: string) => (await call('POST', `${base}/artists`, leader.token, { name })).data.id as string;
  const harpa = await artist('Harpa Cristã');
  const cantor = await artist('Cantor Cristão');

  const catalog = [
    { title: 'Porque Ele Vive', artist_id: harpa, classification_id: celebracao, original_key: 'G' },
    { title: 'Grandioso És Tu', artist_id: harpa, classification_id: adoracao, original_key: 'A' },
    { title: 'Castelo Forte', artist_id: cantor, classification_id: celebracao, original_key: 'C' },
    { title: 'Mais Perto Quero Estar', artist_id: harpa, classification_id: adoracao, original_key: 'F' },
    { title: 'Sou Feliz', artist_id: cantor, classification_id: adoracao, original_key: 'D' },
    { title: 'Firme nas Promessas', artist_id: harpa, classification_id: celebracao, original_key: 'E' },
  ];
  const songs: Array<{ id: string; title: string; artistName: string; originalKey: string }> = [];
  for (const song of catalog) {
    const youtube_url = `https://www.youtube.com/results?search_query=${encodeURIComponent(`${song.title} hino`)}`;
    const created = (await call('POST', `${base}/songs`, leader.token, { ...song, youtube_url })).data;
    const artistName = song.artist_id === harpa ? 'Harpa Cristã' : 'Cantor Cristão';
    songs.push({ id: created.id as string, title: song.title, artistName, originalKey: song.original_key });
  }

  const person = (id: string, name: string, role: string, confirmed?: boolean) => ({
    id,
    userId: id,
    name,
    role,
    ...(confirmed === undefined ? {} : { confirmed }),
  });
  // `guests` is how many name-only people play that day, so participation is not flat.
  const team = (leaderAnswer: boolean | undefined, memberAnswer: boolean | undefined, guests: number[]) => [
    person(leader.user.id, leader.user.name, 'Vocal', leaderAnswer),
    person(member.user.id, member.user.name, 'Violão', memberAnswer),
    ...guests.map((i) => ({ ...GUESTS[i] })),
  ];
  const schedule = (offset: number, title: string, participants: ReturnType<typeof team>, picks: number[]) =>
    call('POST', `${base}/schedules`, leader.token, {
      title,
      date: day(offset),
      time: '19:00',
      requireConfirmation: true,
      participants,
      songs: picks.map((i) => songs[i]),
    });

  // History, with the presence already recorded by the leader.
  const history: Array<[boolean | undefined, boolean | undefined, number[], number[]]> = [
    [true, true, [0, 1, 2, 3], [0, 1, 2]],
    [true, true, [0, 1, 3], [1, 3, 4]],
    [true, false, [1, 2, 3], [0, 2, 5]],
    [true, true, [0, 1, 2, 3], [1, 0, 3]],
    [false, true, [0, 2, 3], [4, 1, 5]],
    [true, true, [0, 1, 2, 3], [0, 1, 2]],
    [true, undefined, [1, 3], [3, 1, 0]],
    [true, true, [0, 1, 2], [5, 2, 1]],
  ];
  for (let i = 0; i < history.length; i += 1) {
    const [leaderAnswer, memberAnswer, guests, picks] = history[i];
    await schedule(-7 * (history.length - i), 'Culto de Domingo', team(leaderAnswer, memberAnswer, guests), picks);
  }

  // Upcoming. The leader stays pending on the first one, to show the confirmation flow live.
  const everyone = [0, 1, 2, 3];
  const next = await schedule(5, 'Culto de Domingo', team(undefined, undefined, everyone), [0, 1, 3]);
  const later = await schedule(12, 'Culto de Santa Ceia', team(true, undefined, everyone), [4, 1, 2]);
  const events = (rehearsal: number) => [
    { type: 'rehearsal', date: day(rehearsal), time: '19:30', location: 'Templo' },
    { type: 'run_through', date: day(rehearsal + 1), time: '20:00', location: 'Online' },
    { type: 'alignment', date: day(rehearsal + 2), time: '19:00', location: 'Sala de reuniões' },
  ];
  const answer = async (scheduleId: string, token: string, planned: ReturnType<typeof events>, replies: boolean[]) => {
    for (let e = 0; e < replies.length; e += 1) {
      await call('PATCH', `${base}/schedules/${scheduleId}/prep-events/${planned[e].type}/response`, token, {
        confirmed: replies[e],
        date: planned[e].date,
        time: planned[e].time,
      });
    }
  };

  for (const [item, rehearsal, memberReplies, leaderReplies] of [
    [next, 2, [true, false, true], []],
    [later, 8, [true, true], [true, true]],
  ] as const) {
    const planned = events(rehearsal);
    await call('PUT', `${base}/schedules/${item.id}/prep-events`, leader.token, { events: planned });
    await call('PATCH', `${base}/schedules/${item.id}/confirmation`, member.token, { confirmed: true });
    await answer(item.id, member.token, planned, [...memberReplies]);
    await answer(item.id, leader.token, planned, [...leaderReplies]);
  }

  const studies = [
    { offset: -14, title: 'Um coração que agradece', bible_ref: 'Salmo 100', body: 'A gratidão vem **antes** do ensaio.\n\n- Leia o salmo em voz alta.\n- Anote três motivos de gratidão.' },
    { offset: -7, title: 'Servir juntos', bible_ref: '1 Coríntios 12:12-27', body: 'Cada função importa.\n\n# Para conversar\n1. Qual é o seu lugar no corpo?\n2. Quem precisa de ajuda no time?' },
    { offset: 0, title: 'Adorar em espírito e em verdade', bible_ref: 'João 4:23-24', body: 'A adoração começa na vida, *não no palco*.\n\n**Nesta semana:**\n- Separe dez minutos por dia para orar pela equipe.\n- Estude as músicas antes do ensaio.' },
  ];
  for (const { offset, ...study } of studies) {
    await call('POST', `${base}/devotionals`, leader.token, { ...study, week_start: day(offset) });
  }

  console.log(`Pronto: ministério "${MINISTRY_NAME}" (${ministry.id}), ${history.length + 2} escalas e ${studies.length} estudos.`);
}

const [leaderEmail, memberEmail] = process.argv.slice(2);
if (!leaderEmail || !memberEmail) {
  throw new Error('Uso: npx tsx scripts/demo-staging-seed.ts <e-mail do líder> <e-mail do membro>');
}
createData(leaderEmail, memberEmail).catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
