import { createServer, Agent, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { S3ServiceException } from '@aws-sdk/client-s3';
import { createR2Client, observeSockets, trackSocketReuse, type R2CallEvent } from './r2-storage';

// Facts about R2 calls (duration, connection reuse) with nothing that identifies content, keys or URLs.

let server: Server | undefined;
afterEach(async () => { await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve())); server = undefined; });

function get(agent: Agent, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, agent, path: '/' }, (res) => { res.resume(); res.on('end', resolve); });
    req.on('error', reject);
    req.end();
  });
}

describe('connection reuse of R2 calls', () => {
  it('reports a new socket for the first request and a reused one for the next, per observed call', async () => {
    server = createServer((_req, res) => res.end('ok'));
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const agent = new Agent({ keepAlive: true });
    trackSocketReuse(agent);
    try {
      const first = await observeSockets(() => get(agent, port));
      const second = await observeSockets(() => get(agent, port));
      const parallel = await Promise.all([observeSockets(() => get(agent, port)), observeSockets(() => get(agent, port))]);
      expect(first.sockets).toEqual([false]);
      expect(second.sockets).toEqual([true]);
      // Each concurrent call only sees its own request.
      expect(parallel.map((call) => call.sockets.length)).toEqual([1, 1]);
      // Outside an observed call nothing is recorded and requests still work.
      await get(agent, port);
    } finally {
      agent.destroy();
    }
  });
});

describe('R2 call events', () => {
  const config = { accountId: 'a'.repeat(32), accessKeyId: 'k', secretAccessKey: 's' };

  it('reports a failed call with the provider error facts only, never the key, URL or message', async () => {
    const events: R2CallEvent[] = [];
    const client = createR2Client(config, (event) => events.push(event));
    const failure = Object.assign(new S3ServiceException({ name: 'TimeoutError', $fault: 'client', $metadata: { httpStatusCode: 503 }, message: 'secret-detail staging/ministry-audio/key' }), { code: 'ECONNRESET' });
    client.config.requestHandler = { handle: vi.fn().mockRejectedValue(failure), destroy: () => {}, metadata: { handlerProtocol: 'http/1.1' } } as never;
    const { HeadObjectCommand } = await import('@aws-sdk/client-s3');
    await expect(client.send(new HeadObjectCommand({ Bucket: 'b', Key: 'staging/ministry-audio/secret/vocals/1.mp3' }))).rejects.toBeDefined();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ operation: 'HeadObject', place: 'staging', outcome: 'error', connection: 'unknown', status: 503, name: 'TimeoutError', code: 'ECONNRESET' });
    expect(typeof events[0]!.ms).toBe('number');
    expect(JSON.stringify(events[0])).not.toMatch(/secret|ministry-audio|vocals/);
  });

  it('does not report a call that never reached the network and succeeded (such as signing a URL)', async () => {
    const events: R2CallEvent[] = [];
    const client = createR2Client(config, (event) => events.push(event));
    const { getSignedUrl } = await import('@aws-sdk/s3-request-presigner');
    const { GetObjectCommand } = await import('@aws-sdk/client-s3');
    await getSignedUrl(client, new GetObjectCommand({ Bucket: 'b', Key: 'objects/ministry-audio/x/y/vocals.mp3' }), { expiresIn: 60 });
    expect(events).toEqual([]);
  });
});
