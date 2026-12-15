const { RW_POLICY: policy, RW_EXIT: code } = process.env;
if (!['non-pass', 'failure', 'never'].includes(policy) || !['0', '1', '2', '3', '4'].includes(code)) {
  throw new Error('Invalid fail-on policy or missing exit code');
}
if (Number(code) >= 3 || policy === 'non-pass' || (policy === 'failure' && code === '1'))
  process.exitCode = Number(code);
