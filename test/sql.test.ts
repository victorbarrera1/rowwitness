import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findForbiddenSql, quoteIdent, sqlLiteral, stripSqlNoise } from '../src/engine/sql.js';

test('quoteIdent doubles inner quotes', () => {
  assert.equal(quoteIdent('a"b'), '"a""b"');
});

test('sqlLiteral renders every value type', () => {
  assert.equal(sqlLiteral(null), 'NULL');
  assert.equal(sqlLiteral(3), '3');
  assert.equal(sqlLiteral(2.5), '2.5');
  assert.equal(sqlLiteral(10n), '10');
  assert.equal(sqlLiteral("it's"), "'it''s'");
  assert.equal(sqlLiteral(new Uint8Array([1, 255])), "X'01FF'");
  assert.throws(() => sqlLiteral(Number.NaN), RangeError);
});

test('stripSqlNoise removes comments and quoted text', () => {
  const s = stripSqlNoise(`SELECT 'attach' -- attach\n/* attach */ "attach" [attach] \`attach\` FROM t`);
  assert.ok(!/attach/i.test(s), s);
  assert.match(s, /SELECT/);
});

test('guard refuses ATTACH, DETACH, VACUUM INTO and load_extension', () => {
  assert.deepEqual(
    findForbiddenSql("ATTACH DATABASE 'prod.db' AS prod;").map((v) => v.rule),
    ['attach'],
  );
  assert.deepEqual(findForbiddenSql('detach prod;').map((v) => v.rule), ['detach']);
  assert.deepEqual(findForbiddenSql("VACUUM INTO '/tmp/copy.db';").map((v) => v.rule), ['vacuum_into']);
  assert.deepEqual(findForbiddenSql("SELECT load_extension('x');").map((v) => v.rule), ['load_extension']);
});

test('guard ignores the words inside strings, comments and identifiers', () => {
  assert.deepEqual(findForbiddenSql("INSERT INTO notes (body) VALUES ('please attach the file');"), []);
  assert.deepEqual(findForbiddenSql('-- we used to ATTACH here\nVACUUM;'), []);
  assert.deepEqual(findForbiddenSql('CREATE TABLE "attach" (id INTEGER PRIMARY KEY);'), []);
});
