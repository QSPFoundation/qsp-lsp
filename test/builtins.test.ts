import { describe, it, expect } from 'vitest';
import { argCountsFor, existsIn, forVersion, lookupBuiltin } from '../src/parser/builtins';
import type { SyntaxVersion } from '../src/common/syntaxVersion';

const as = (name: string, version: SyntaxVersion) => forVersion(lookupBuiltin(name)!, version);

// Each was checked in the libraries' sources and by running it on the 5.9.5
// and 5.9.6 libraries.
describe('builtins by syntax version', () => {
  it('FREELIB takes the file to remove from 5.9.6 on', () => {
    expect(as('freelib', '5.9.6').signature).toBe('FREELIB [$file]');
    expect(argCountsFor('freelib', '5.9.6')).toEqual({ min: 0, max: 1 });
    expect(as('freelib', '5.9.5').signature).toBe('FREELIB');
    expect(argCountsFor('freelib', '5.9.5')).toEqual({ min: 0, max: 0 });
  });

  it('TRIM removes line breaks too from 5.9.5 on, not in 5.7', () => {
    expect(as('trim', '5.9.6').description).toMatch(/spaces, tabs and line breaks/);
    expect(as('trim', '5.9.5').description).toMatch(/spaces, tabs and line breaks/);
    expect(as('trim', '5.7.0').description).toBe('Removes spaces and tabs from the start and end of the text');
  });

  it('QSPVER passes an argument to the player, and what comes back without an answer differs', () => {
    expect(as('qspver', '5.9.6').signature).toBe('QSPVER([$parameter])');
    expect(as('qspver', '5.9.6').description).toMatch(/empty if the player has none$/);
    expect(as('qspver', '5.9.5').signature).toBe('QSPVER([$parameter])');
    expect(as('qspver', '5.9.5').description).toMatch(/or the version if the player doesn't take it$/);
    expect(as('qspver', '5.7.0').signature).toBe('QSPVER');
    expect(argCountsFor('qspver', '5.7.0')).toEqual({ min: 0, max: 0 });
  });

  it('ADDQST, ADDLIB, KILLQST and DELLIB are gone from 5.9.5 on', () => {
    for (const name of ['addqst', 'addlib', 'killqst', 'dellib']) {
      expect(existsIn(lookupBuiltin(name)!, '5.7.0')).toBe(true);
      expect(existsIn(lookupBuiltin(name)!, '5.9.5')).toBe(false);
      expect(existsIn(lookupBuiltin(name)!, '5.9.6')).toBe(false);
    }
    expect(as('killqst', '5.9.5').description).toMatch(/ordinary variable/);
    expect(as('addqst', '5.7.0').description).toBe('Add locations from the specified file');
  });
});
