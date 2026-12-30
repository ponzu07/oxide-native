import {readFileSync} from 'node:fs';

const open = 'Open host.exp.Exponent with URL exp://127.0.0.1:8081?';
const failure = 'error: -[SmokeTests.SmokeTests testExample] : ';
const launchTimeout = failure + 'Failed to launch host.exp.Exponent: Timed out while opening an application with a url.';
const queryTimeout = failure + 'Failed to get matching snapshots: Timed out while evaluating UI query.';

function canRetry(log) {
  const parts = log.split(open);
  const errors = log.match(/error:.*/g) ?? [];
  if (parts.length !== 2 || errors.length !== 1 || !parts[1].includes(errors[0])) return false;
  if (errors[0] !== launchTimeout && errors[0] !== queryTimeout) return false;

  // 最初の画面を探す間だけ許可する。操作後や未知の手順では失敗をそのまま返す。
  const before = parts[1].split(errors[0])[0];
  const steps = [...before.matchAll(/\bt\s*=\s*\S+s[ \t]+(.+)/g)].map(match => match[1].trim());
  const wait = 'Waiting 120.0s for Any (First Match) to exist';
  const expectedWaits = errors[0] === launchTimeout ? 0 : 1;
  if (steps.filter(step => step === wait).length !== expectedWaits) return false;
  return steps.every(step =>
    step === 'Launch host.exp.Exponent' ||
    step === 'Setting up automation session' ||
    step === 'Wait for host.exp.Exponent to idle' ||
    step === wait ||
    step.startsWith('Checking `Expect predicate `existsNoRetry == 1`') ||
    step === 'Checking existence of `Any (First Match)`' ||
    step === 'Capturing element debug description');
}

process.exitCode = canRetry(readFileSync(0, 'utf8')) ? 0 : 1;
