import { describe, it, expect, beforeAll } from 'vitest';
import { QspTreeSitterParser } from '../src/parser/treeSitter';
import { initParser, runDiagnostics } from './testHelpers';
import type { SyntaxVersion } from '../src/common/syntaxVersion';

// What QSP does with each line was checked on the 5.9.5 and 5.9.6 libraries:
// `local i, j, k = 0, z = 1` leaves k and z empty (5.9.6) or 0 (5.9.5), and
// extra values are a tuple in the last name (5.9.6) or a type mismatch for a
// number (5.9.5), while text gets the tuple written out.
describe('multipleAssignment', () => {
  const parser = new QspTreeSitterParser();
  beforeAll(async () => { await initParser(parser); });

  const loc = (body: string) => `# t\n${body}\n--- t ---\n`;
  const found = (body: string, syntaxVersion: SyntaxVersion = '5.9.6') =>
    runDiagnostics(parser, loc(body), { multipleAssignment: true, syntaxVersion })
      .map(d => `${d.range.start.line}:${d.range.start.character}-${d.range.end.character} ${d.message}`);

  it('says that a name = value among the values compares (reported by Alex Versus)', () => {
    expect(found('local i, j, k = 0, z = 1')).toEqual([
      "1:19-24 'z = 1' here compares, it doesn't assign: QSP gives the values to the names in order. "
        + 'Write the names, then their values: local a, b = 1, 2',
    ]);
    // Each comparison, and nothing about the count: it is off because of them.
    expect(found('local i, j, k=0, z =1, a, b = 2').map(m => m.split(' ')[0] + ' ' + m.split(' ')[1]))
      .toEqual(["1:17-21 'z", "1:26-31 'b"]);
    expect(found('set a = 1, b = 2')[0]).toMatch(/^1:11-16 'b = 2' here compares.*: set a, b = 1, 2$/);
    expect(found('a = 1, $б = 2')[0]).toMatch(/^1:7-13 '\$б = 2' here compares.*: a, b = 1, 2$/);
  });

  it('names the names left without a value', () => {
    expect(found('local i, j, k = 0')).toEqual([
      "1:9-13 'j' and 'k' get no value and stay empty: QSP gives the values to the names in order, "
        + 'and there are 3 names and 1 value. Write a value for each name',
    ]);
    expect(found('a, b, $имя = 1, 2')).toEqual([
      "1:6-10 '$имя' gets no value and stays empty: QSP gives the values to the names in order, "
        + 'and there are 3 names and 2 values. Write a value for each name',
    ]);
    // A value that can't be a tuple is one value.
    expect(found("local a, b = $func('f')")[0]).toMatch(/^1:9-10 'b' gets no value/);
    expect(found('a, b = len($s)')[0]).toMatch(/^1:3-4 'b' gets no value/);
    // A tuple literal spreads, and its elements are the values.
    expect(found('local a, b, c = [1, 2]')[0]).toMatch(/^1:12-13 'c' gets no value/);
  });

  it('tells which name takes the values left over, and that 5.9.5 stops for a number', () => {
    expect(found('local i, j = 1, 2, 3')).toEqual([
      "1:16-20 There are 2 names and 3 values: QSP gives the last name, 'j', every value left as a tuple. "
        + 'Write a value for each name, or name it %j to keep the tuple',
    ]);
    expect(found('local i, j = 1, 2, 3', '5.9.5')).toEqual([
      "1:16-20 There are 2 names and 3 values: QSP gives the last name, 'j', every value left as a tuple, "
        + 'and QSP 5.9.5 stops here with a type mismatch. Write a value for each name',
    ]);
    expect(found("i, $s = 1, 'a', 'b'", '5.9.5')[0]).toMatch(/'\$s', every value left as a tuple\. .* name it %s/);
    expect(found('local a, b = [1, 2, 3]')[0]).toMatch(/^1:13-22 There are 2 names and 3 values/);
  });

  it('leaves alone what does what it reads', () => {
    for (const body of [
      'local a, b',
      'local a, b = 1, 2',
      'local a, %t = 1, 2, 3',       // the tuple is wanted
      'local a, b = %t',             // its size isn't known
      'local a, b = arrpack("x")',
      "$a, $b = func('f')",          // the location may return a tuple (an engine test of QSP does)
      "a, b = dyneval('result = [1, 2]')",
      'a, b = x',                    // a name without a prefix may hold one
      'a, b = t + 1',                // so may a sum: it adds to each item
      'x = y = 1',                   // one name, one value: a comparison on purpose
      'local a, b = (x = 1), 2',
      'a, b = 1, 2 <> 3',
      'a = 1, 2',                    // one name takes them all as a tuple
      'x += 1',
    ]) {
      expect(found(body), body).toEqual([]);
    }
  });

  it('checks code in blocks, and not in QSP 5.7, which has no multiple assignment', () => {
    expect(found('dynamic { local a, b = 1 }')[0]).toMatch(/^1:19-20 'b' gets no value/);
    expect(runDiagnostics(parser, loc('local i, j, k = 0, z = 1'), { multipleAssignment: true, syntaxVersion: '5.7.0' }))
      .toEqual([]);
  });

  it('can be turned off', () => {
    expect(runDiagnostics(parser, loc('local i, j, k = 0'), { multipleAssignment: false, syntaxVersion: '5.9.6' }))
      .toEqual([]);
  });
});
