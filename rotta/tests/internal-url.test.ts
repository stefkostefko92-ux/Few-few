import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isInternalUrl } from '../src/routing/internal-url.js';

/** OSRM е само във вътрешната мрежа (SPEC инв. 83): координатите не излизат към трета страна. */

test('83: вътрешни адреси', () => {
  for (const url of [
    'http://osrm:5000',
    'http://rotta-osrm-1:5000/',
    'http://localhost:5000',
    'http://127.0.0.1:5000',
    'http://10.1.2.3',
    'http://172.16.0.1',
    'http://172.31.255.255:5000',
    'http://192.168.1.10',
    'http://[::1]:5000',
    'http://[fd12:3456::1]:5000',
    'http://[fc00::1]',
    'http://osrm.internal:5000',
  ]) {
    assert.equal(isInternalUrl(url), true, url);
  }
});

test('83: публични и съмнителни адреси', () => {
  for (const url of [
    'https://router.project-osrm.org',
    'http://8.8.8.8',
    'http://172.32.0.1',
    'http://172.15.0.1',
    'http://192.169.0.1',
    'http://169.254.169.254',
    'http://100.64.0.1',
    'http://0.0.0.0',
    'http://[2001:db8::1]',
    // fc00::/7 иска две шестнадесетични цифри след fc/fd: това са 00fc::, 00fd:: и 0fcd::
    'http://[fc::1]',
    'http://[fd::]',
    'http://[fcd::1]',
    'http://osrm.example.com',
    'http://localhost.evil.com',
    'http://127.0.0.1.nip.io',
    'ftp://osrm',
    'не е адрес',
  ]) {
    assert.equal(isInternalUrl(url), false, url);
  }
});
