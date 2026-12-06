import { spawn, type ChildProcess } from 'node:child_process';
import net from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import {
  extractConflictPortFromLine,
  killPortProcess,
  parseNetstatListening,
  scanListeningPorts,
} from '../src/portScanner.js';

const spawned: ChildProcess[] = [];

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

afterEach(async () => {
  while (spawned.length > 0) {
    const child = spawned.pop()!;
    if (child.pid && child.exitCode === null) {
      await killPortProcess(child.pid).catch(() => {});
    }
  }
});

describe('portScanner & Rogue Port Killer', () => {
  it('extracts conflicting ports from EADDRINUSE error lines', () => {
    expect(extractConflictPortFromLine('Error: listen EADDRINUSE: address already in use :::3000')).toBe(
      3000
    );
    expect(extractConflictPortFromLine('Port 5173 is already in use')).toBe(5173);
    expect(extractConflictPortFromLine('Server running on http://localhost:8000')).toBeNull();
  });

  it('parses Windows netstat listening entries and ignores PID 0/4', () => {
    const sample = [
      '  TCP    0.0.0.0:135            0.0.0.0:0              LISTENING       1100',
      '  TCP    127.0.0.1:5173         0.0.0.0:0              LISTENING       14208',
      '  TCP    [::1]:8000             [::]:0                 LISTENING       9021',
      '  TCP    0.0.0.0:445            0.0.0.0:0              LISTENING       4',
      '  TCP    127.0.0.1:5173         127.0.0.1:59001        ESTABLISHED     14208',
    ].join('\r\n');
    expect(parseNetstatListening(sample)).toEqual([
      { port: 135, pid: 1100 },
      { port: 5173, pid: 14208 },
      { port: 8000, pid: 9021 },
    ]);
  });

  it('refuses to kill protected system PIDs or its own PID', async () => {
    await expect(killPortProcess(0)).rejects.toThrow(/protected PID/);
    await expect(killPortProcess(4)).rejects.toThrow(/protected PID/);
    await expect(killPortProcess(process.pid)).rejects.toThrow(/protected PID/);
  });

  it('detects a real rogue listener port and terminates it cleanly', async () => {
    const port = await getFreePort();
    // Ensure port is in typical non-ephemeral range if possible; if OS assigned >=49152 still test via a lower dev port
    const targetPort = port < 49152 ? port : 41889;

    const child = spawn(
      process.execPath,
      [
        '-e',
        `const http=require('http');http.createServer((q,r)=>r.end('hi')).listen(${targetPort},'127.0.0.1',()=>console.log('READY'));`,
      ],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }
    );
    spawned.push(child);

    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Rogue listener did not start')), 6000);
      child.stdout?.on('data', (chunk: Buffer) => {
        if (chunk.toString().includes('READY')) {
          clearTimeout(t);
          resolve();
        }
      });
    });

    const ports = await scanListeningPorts();
    const found = ports.find((p) => p.port === targetPort);
    expect(found).toBeDefined();
    expect(found?.pid).toBe(child.pid);
    expect(found?.managedByLauncher).toBe(false);

    await killPortProcess(found!.pid);
    await new Promise((r) => setTimeout(r, 350));

    const after = await scanListeningPorts();
    expect(after.find((p) => p.port === targetPort)).toBeUndefined();
  });
});
