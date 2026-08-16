import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { io, Socket } from 'socket.io-client';
import request from 'supertest';
import { GenericContainer, StartedTestContainer, Wait } from 'testcontainers';
import { AppModule } from '../src/app.module';
import { Ack, RoomEvent, RoomSummary } from '../src/common/schemas';

type JoinData = { room: string; events: RoomEvent[]; users: string[] };

describe('Realtime channels (acceptance)', () => {
  let app: INestApplication;
  let baseUrl: string;
  let redisContainer: StartedTestContainer | undefined;
  let userSeq = 0;

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET ?? 'test-secret';
    process.env.JWT_EXPIRES_IN = '1h';

    if (!process.env.REDIS_URL) {
      redisContainer = await new GenericContainer('redis:7-alpine')
        .withExposedPorts(6379)
        .withWaitStrategy(Wait.forLogMessage('Ready to accept connections'))
        .start();
      const host = redisContainer.getHost();
      const port = redisContainer.getMappedPort(6379);
      process.env.REDIS_URL = `redis://${host}:${port}`;
    }

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
    // Ensure admin seed runs
    await app.listen(0);
    const address = app.getHttpServer().address();
    if (address && typeof address === 'object') {
      baseUrl = `http://127.0.0.1:${address.port}`;
    } else {
      throw new Error('Failed to resolve test server address');
    }
  }, 120000);

  afterAll(async () => {
    try {
      await app?.close();
    } catch {
      // ignore shutdown races with Redis
    }
    if (redisContainer) {
      await redisContainer.stop();
    }
  });

  function uniqueUser(prefix = 'user'): string {
    userSeq += 1;
    return `${prefix}${userSeq}${Date.now().toString().slice(-4)}`;
  }

  async function registerAndLogin(username: string, password = 'secret1') {
    await request(app.getHttpServer())
      .post('/auth/register')
      .send({ username, password })
      .expect(201);
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ username, password })
      .expect(200);
    return res.body as { accessToken: string; username: string; role: string };
  }

  async function login(username: string, password: string) {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ username, password })
      .expect(200);
    return res.body as { accessToken: string; username: string; role: string };
  }

  async function createRoom(token: string, id: string) {
    const res = await request(app.getHttpServer())
      .post('/rooms')
      .set('Authorization', `Bearer ${token}`)
      .send({ id })
      .expect(201);
    return res.body as RoomSummary;
  }

  function connectSocket(token: string): Promise<Socket> {
    return new Promise((resolve, reject) => {
      const socket = io(baseUrl, {
        auth: { token },
        transports: ['websocket'],
        forceNew: true,
      });
      const timer = setTimeout(() => {
        socket.close();
        reject(new Error('Socket connect timeout'));
      }, 10000);
      socket.on('connect', () => {
        clearTimeout(timer);
        resolve(socket);
      });
      socket.on('connect_error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });
  }

  function emitAck<T>(socket: Socket, event: string, payload: unknown): Promise<Ack<T>> {
    return new Promise((resolve) => {
      socket.emit(event, payload, (ack: Ack<T>) => resolve(ack));
    });
  }

  function waitForEvent<T>(socket: Socket, event: string, timeoutMs = 5000): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timeout waiting for ${event}`)), timeoutMs);
      socket.once(event, (data: T) => {
        clearTimeout(timer);
        resolve(data);
      });
    });
  }

  function expectConnectRejected(auth: Record<string, unknown>): Promise<void> {
    return new Promise((resolve, reject) => {
      const socket = io(baseUrl, {
        auth,
        transports: ['websocket'],
        forceNew: true,
      });
      const timer = setTimeout(() => {
        socket.close();
        reject(new Error('Expected connection to be rejected'));
      }, 5000);
      socket.on('connect', () => {
        clearTimeout(timer);
        socket.close();
        reject(new Error('Should not connect'));
      });
      socket.on('connect_error', () => {
        clearTimeout(timer);
        socket.close();
        resolve();
      });
    });
  }

  it('A1: rooms, events, presence, history', async () => {
    const alice = await registerAndLogin(uniqueUser('alice'));
    const bob = await registerAndLogin(uniqueUser('bob'));
    const room = `room_${Date.now()}`;
    await createRoom(alice.accessToken, room);

    const socketA = await connectSocket(alice.accessToken);
    const socketB = await connectSocket(bob.accessToken);
    const userListForB = waitForEvent<{ room: string; users: string[] }>(socketB, 'user:list');

    const joinA = await emitAck<JoinData>(socketA, 'room:join', { room });
    expect(joinA.ok).toBe(true);
    if (!joinA.ok) return;

    const joinB = await emitAck<JoinData>(socketB, 'room:join', { room });
    expect(joinB.ok).toBe(true);
    if (!joinB.ok) return;
    expect(joinB.data.users).toEqual(
      expect.arrayContaining([alice.username, bob.username]),
    );

    const usersBroadcast = await userListForB;
    expect(usersBroadcast.users).toEqual(
      expect.arrayContaining([alice.username, bob.username]),
    );

    const eventPromise = waitForEvent<RoomEvent>(socketB, 'event:new');
    const created = await emitAck<RoomEvent>(socketA, 'event:new', {
      room,
      kind: 'message',
      message: 'hello room',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.data.author).toBe(alice.username);

    const received = await eventPromise;
    expect(received.id).toBe(created.data.id);

    const carol = await registerAndLogin(uniqueUser('carol'));
    const socketC = await connectSocket(carol.accessToken);
    const joinC = await emitAck<JoinData>(socketC, 'room:join', { room });
    expect(joinC.ok).toBe(true);
    if (!joinC.ok) return;
    expect(joinC.data.events.some((e) => e.id === created.data.id)).toBe(true);

    socketA.close();
    socketB.close();
    socketC.close();
  });

  it('A2: authentication failures and admin seed', async () => {
    await request(app.getHttpServer()).get('/events/demo').expect(401);
    await request(app.getHttpServer())
      .get('/events/demo')
      .set('Authorization', 'Bearer not-a-token')
      .expect(401);
    await request(app.getHttpServer()).post('/auth/token').send({ username: 'x' }).expect(404);
    await request(app.getHttpServer())
      .post('/auth/register')
      .send({ username: 'admin', password: 'admin12' })
      .expect(409);

    const admin = await login('admin', 'admin');
    expect(admin.role).toBe('admin');

    await expectConnectRejected({});
    await expectConnectRejected({ token: 'invalid' });
  });

  it('A3: REST history after WS publish', async () => {
    const dave = await registerAndLogin(uniqueUser('dave'));
    const room = `rest_${Date.now()}`;
    await createRoom(dave.accessToken, room);
    const socket = await connectSocket(dave.accessToken);
    await emitAck(socket, 'room:join', { room });
    const created = await emitAck<RoomEvent>(socket, 'event:new', {
      room,
      kind: 'notification',
      message: 'persisted',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const res = await request(app.getHttpServer())
      .get(`/events/${room}`)
      .set('Authorization', `Bearer ${dave.accessToken}`)
      .expect(200);
    expect(res.body.events.some((e: RoomEvent) => e.id === created.data.id)).toBe(true);
    socket.close();
  });

  it('A4: validation errors', async () => {
    await request(app.getHttpServer())
      .post('/auth/register')
      .send({ username: '!', password: 'secret1' })
      .expect(400);

    const erin = await registerAndLogin(uniqueUser('erin'));
    const socket = await connectSocket(erin.accessToken);
    const badJoin = await emitAck(socket, 'room:join', { room: 'missing_room_xyz' });
    expect(badJoin.ok).toBe(false);

    const room = `valid_${Date.now()}`;
    await createRoom(erin.accessToken, room);
    const join = await emitAck<JoinData>(socket, 'room:join', { room });
    expect(join.ok).toBe(true);
    const badEvent = await emitAck(socket, 'event:new', {
      room,
      kind: 'message',
      message: '',
    });
    expect(badEvent.ok).toBe(false);
    socket.close();
  });

  it('A5: room registry limits and delete rules', async () => {
    const owner = await registerAndLogin(uniqueUser('owner'));
    const other = await registerAndLogin(uniqueUser('other'));
    const admin = await login('admin', 'admin');

    const socketOther = await connectSocket(other.accessToken);
    const createdEvt = waitForEvent<RoomSummary>(socketOther, 'room:created');

    const room = `reg_${Date.now()}`;
    await createRoom(owner.accessToken, room);
    const broadcast = await createdEvt;
    expect(broadcast.id).toBe(room);

    const list = await request(app.getHttpServer())
      .get('/rooms')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(list.body.rooms.some((r: RoomSummary) => r.id === room)).toBe(true);

    for (let i = 0; i < 4; i += 1) {
      await createRoom(owner.accessToken, `${room}_${i}`);
    }
    await request(app.getHttpServer())
      .post('/rooms')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ id: `${room}_overflow` })
      .expect(409);

    await request(app.getHttpServer())
      .delete(`/rooms/${room}`)
      .set('Authorization', `Bearer ${other.accessToken}`)
      .expect(403);

    const victim = `victim_${Date.now()}`;
    await createRoom(other.accessToken, victim);
    const deletedEvt = waitForEvent<{ id: string }>(socketOther, 'room:deleted');
    await request(app.getHttpServer())
      .delete(`/rooms/${victim}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    const deleted = await deletedEvt;
    expect(deleted.id).toBe(victim);

    const users = await request(app.getHttpServer())
      .get(`/rooms/${room}/users`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(Array.isArray(users.body.users)).toBe(true);

    socketOther.close();
  });
});
