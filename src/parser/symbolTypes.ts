/**
 * Core types for the QSP symbol table and binding analysis.
 *
 * Shared between LocationSymbols and DocumentSymbols — extracted to a
 * separate module so both can import it without circular dependencies.
 */

import type { TargetPattern } from './targetPattern';
import type { ScopePath } from './scopeUtils';

export interface SymbolLocation {
  /** URI of the document */
  uri: string;
  /** 0-based line */
  line: number;
  /** 0-based column */
  column: number;
  /** End line */
  endLine: number;
  /** End column */
  endColumn: number;
  /**
   * Scope identifier — labels inside different act blocks get different
   * scopeIds so they are not flagged as duplicates of each other.
   * 0 = top-level (outside any act), >0 = inside an act block.
   */
  scopeId?: number;
  /**
   * Local variable base-names visible at this call site, mapped to the
   * scopeId of the innermost `LOCAL` declaration for that name.
   * Populated on locationRef references (gs/func/@/@@) and on
   * dynamic/dyneval code-block references to enable cross-location
   * local-variable tracking.
   */
  localsInScope?: ReadonlyMap<string, number>;
  /**
   * Category of call that created this location reference.
   * 'func' = func/@, 'gosub' = gosub/gs/@@, 'goto' = goto/gt/xgoto/xgt, 'desc' = desc.
   */
  callType?: 'func' | 'gosub' | 'goto' | 'desc';
  /** Whether this reference is a definition (assignment LHS or LOCAL declaration). */
  isDefinition?: boolean;
  /**
   * For location-call references (gs/gosub/func/@/@@/gt/goto/xgt/xgoto)
   * and inline dynamic/dyneval blocks, the number of *extra* positional
   * arguments after the location/block (i.e. those passed via `args`).
   * `undefined` for non-call references.
   */
  argCount?: number;
  /**
   * For a call of a location, what is known of its first arguments (see
   * targetPattern.ts), so the jump graph can resolve `gt $args[0]` in the
   * callee. Absent when none of them says anything.
   */
  argPatterns?: ReadonlyArray<TargetPattern | undefined>;
  /**
   * Full source text of the call site (statement, function call, or
   * `@`/`@@` user call) — used by hover renderers to display "Called
   * from" / "Navigated from" entries verbatim.  Whitespace inside is
   * collapsed to single spaces.  `undefined` for non-call references.
   */
  callText?: string;
  /**
   * Whether this reference is a genuine read of the variable — not a
   * definition (plain `=` or `local`) and not the LHS of a compound
   * assignment (`+=` / `-=` / `*=` / `/=`).  Compound LHS refs are
   * neither proper reads nor proper writes: they count as references
   * for go-to-definition / find-references, but NOT as reads for
   * `unusedVariables` and NOT as definitions that would suppress
   * `uninitializedVariables`.
   */
  isProperUsage?: boolean;
  /**
   * The scopes around this reference, on the ones the variable checks
   * start from (a variable's first reference and first read): they run
   * on symbols whose tree is gone (`recordCheckScopes` in extractSymbols.ts).
   */
  scopePath?: ScopePath;
  /**
   * For `args` references: true iff this ref consumes a caller slot —
   * either a plain read or a compound-LHS read-then-write (the
   * compound op reads `args[i]` at runtime even though static
   * analysis treats it as neither read nor write).  Undefined for
   * pure overwrites (`args[0] = …`) and refs to other variables.
   *
   * Consumed by `extraArgsToTargetWithoutArgs`.
   */
  argsConsumer?: boolean;
  /**
   * The name of an array in ALIAS (`alias a = 'arr1'`): a reference that
   * neither reads nor writes it.
   */
  aliasName?: true;
  /**
   * Literal slot index of an `args[N]` consumer (`args[2]` → `2`).
   * Undefined when `argsConsumer` is also undefined (not an args
   * consumer) or when the index is opaque (bare `args`, non-literal).
   */
  argsIndex?: number;
}

export interface QspSymbol {
  /** Name as written in source */
  name: string;
  /** Lowercase for case-insensitive matching */
  nameLower: string;
  /** Symbol kind */
  kind: QspSymbolKind;
  /** Where this symbol is defined (first assignment or declaration) */
  definition?: SymbolLocation;
  /**
   * True iff this symbol has at least one value-bearing definition —
   * an assignment with an RHS (`x = 10`, `local x = 10`), or a
   * side-effect write that produces a value (`setvar 'x', 1`,
   * `copyarr 'x', src`, …).  A bare `local x` declaration is a
   * definition (it pins the local in scope) but is NOT value-bearing,
   * and a compound assignment (`x += 1`) is neither a definition nor
   * a proper write (so it does not set this flag) — though its
   * binding is still recorded for hover/possible-values.
   *
   * The `uninitializedVariables` diagnostic uses this flag so that
   * reads of `local x` (with no companion assignment) still warn even
   * when a same-named global is assigned elsewhere — the local
   * shadows the global with an empty value.
   */
  hasValueDefinition?: boolean;
  /** Full range of the containing block (e.g. act…end) */
  blockRange?: SymbolLocation;
  /** All references to this symbol */
  references: SymbolLocation[];
  /** Is this a local variable? */
  isLocal: boolean;
  /** Containing location name (for scoping) */
  locationName?: string;
  /** Type prefixes used to access this variable ('#', '$', '%'). */
  prefixes?: Set<string>;
  /** Scope ID for local variables (0 = top-level). */
  scopeId?: number;
  /**
   * For a local of ALIAS (QSP 5.9.6), which shares an array instead of
   * holding a value: a read or write through it is one of the array.
   */
  alias?: {
    /** The arrays its ALIAS statements name in strings, lowercase, without a prefix. */
    targets: string[];
    /** Some ALIAS gives the array's name by an expression (`alias a = $name`). */
    unknownTarget?: true;
    /** How many ALIAS statements declare it: its definitions past these are writes. */
    declarations: number;
  };
}

export enum QspSymbolKind {
  Variable = 'variable',
  Location = 'location',
  Label = 'label',
  Action = 'action',
  Object = 'object',
  UserFunction = 'user_function',
}

/**
 * QSP type-prefix forms.  In modern QSP a variable like `player` has
 * a single underlying value; the prefix on a read or write is just a
 * type-coercion lens, not a separate slot — `$player`, `#player`, and
 * `%player` all read or write the same variable.  `'#'` is the
 * explicit numeric prefix.  We retain the prefix used at each binding
 * / read site as metadata so diagnostics (e.g. `mixedVariablePrefixes`)
 * can still surface inconsistent usage.
 */
export type TypePrefix = '#' | '$' | '%';

/**
 * Compound assignment operators.
 *
 *   `'+='` / `'-='` / `'*='` / `'/='` — explicit compound forms.
 *   `'other'` — a plain `=` assignment whose RHS references the same
 *     base name as the LHS (`hp = hp + 5`, `$s = ucase($s)`, …).
 *     Semantically equivalent to a compound form: the LHS is a
 *     read-then-write of the same slot, so static analysis treats it
 *     as neither a proper read nor a proper write and the binding is
 *     not a definition.
 *
 * Only the single-LHS case is detected as `'other'`; multi-LHS forms
 * (`a, b = b, a`) keep their per-pair classification because the
 * tree-sitter AST flattens RHS comma-lists at statement level.
 */
export type CompoundOp = '+=' | '-=' | '*=' | '/=' | 'other';

/**
 * A statically-known reference structure for a variable write.
 *
 * Only three shapes matter for analysis — the user-visible rendering
 * of the assignment uses `VariableBinding.stmtText` (the literal
 * source line), so we don't try to reconstruct the value here.
 *
 * - `code-block`: the RHS was a `{…}` block.  `blockRange` and
 *   `bodyWrites` drive `dynamic` / `dyneval` dispatch resolution.
 * - `var-ref`: the RHS was a bare unindexed variable reference
 *   (or a bare zero-arg function call).  Enables chain following
 *   so dynamic dispatch can transit through scalar variables.
 * - `expr`: anything else (literals, indexed reads, arithmetic,
 *   calls with args, tuples, compound writes, opaque unpacks).
 *   No chain edge is established; consumers fall back to `stmtText`.
 */
export type BindingValue =
  | {
      kind: 'code-block';
      blockRange: SymbolLocation;
      /**
       * Writes that happen inside this code block's body.  Populated
       * at extraction time so cross-location var-mediated dynamic/dyneval
       * dispatch (where the block is held in a caller-local `$code` and
       * called in a callee's `dynamic $code`) can flow these writes back
       * to caller-locals via the call graph.
       *
       * `varBaseName` is the lowercased base name (no prefix).  The
       * write prefix lives on the nested `binding.writePrefix`.
       */
      bodyWrites?: Array<{ varBaseName: string; binding: VariableBinding }>;
    }
  | {
      kind: 'var-ref';
      /** Lowercased base name of the RHS variable (no prefix). */
      varBaseName: string;
    }
  | {
      kind: 'expr';
      /**
       * What is known of the value when it is a literal, or a string built
       * from literals and variables (see targetPattern.ts). Set for writes
       * to `$` variables and for single literals; the jump graph resolves
       * `gt $next` through it.
       */
      pattern?: TargetPattern;
    };

/**
 * A single `<var> = <rhs>` or `local <var> = <rhs>` binding site.
 * Stored in `LocationSymbols.variableBindings[<base name>]` — keyed
 * by the lowercased BASE name with no type prefix, since QSP variables
 * have a single underlying value regardless of `$/#/%` prefix usage.
 * The LHS prefix used at the write site is preserved on `writePrefix`
 * for diagnostics that care about prefix consistency.
 */
export interface VariableBinding {
  value: BindingValue;
  /** Range of the whole assignment statement. */
  stmtLoc: SymbolLocation;
  /**
   * Literal source text of the binding statement (whitespace
   * collapsed, length-capped).  This is what hover surfaces render
   * — no LHS=RHS reconstruction, just the line the user wrote.
   * Empty for non-source bindings (e.g. declaration-only `local x`
   * passes still capture the `local x` slice, but synthetic
   * bindings without a source statement leave it empty).
   */
  stmtText: string;
  /** True when declared via `local …` — scope-limited binding. */
  isLocal: boolean;
  /**
   * Type prefix used on the LHS at the write site (`$x = …` → `'$'`).
   * `'#'` for un-prefixed writes.  Carried for diagnostic
   * surfaces; the binding's storage identity is the base name.
   */
  writePrefix?: TypePrefix;
  /**
   * True when the LHS has no prefix. In 5.9.5 that is a number; in 5.9.6
   * the variable keeps whatever type it is given.
   */
  untypedWrite?: true;
  /**
   * True iff this binding actually stores a value into the variable.
   *
   *   value-bearing (true): assignment / `local x = …` /
   *     `setvar` / `scanstr` / `unpackarr` / `copyarr`-dest / a
   *     `code-block` definition.  Compound operators (`+=`, `-=`, …)
   *     are also value-bearing at runtime (they store a new value)
   *     and are additionally flagged by `compoundOp`; static
   *     analysis treats them as neither a proper read nor a proper
   *     write (see `isProperUsage`).
   *   non-value-bearing (false): bare `local x` declarations (pin
   *     a fresh empty slot in scope), and the read/permute/reset
   *     side-effects `sortarr` / `killvar` / `menu`.
   *
   * Consumed by chain-aware diagnostics (uninitialized variables,
   * mixed type prefixes) so that a use whose only "binding" is a
   * non-value-bearing declaration or `sortarr` reference still warns.
   */
  isValueBearing?: boolean;
  /**
   * Key (`scopeKeyOf`) of the nearest enclosing scope-forming node
   * (act_block, loop_block, if_block, code_block…), or 0 when the
   * binding lives at the top level of the location.  Used by the
   * dataflow pass to decide which bindings are visible at each
   * `dynamic <var>` / `dyneval(<var>, …)` call site.
   *
   * Not shared with the main walker's numeric `scopeId` — different
   * identifier space.  Consumers should treat this as an opaque
   * grouping key and use `isolationKey` for visibility.
   */
  scopeKey: number;
  /**
   * Key (`scopeKeyOf`) of the nearest enclosing *isolating* scope
   * ancestor (act_*, non-dynamic code_block), or 0 when none.
   * Bindings with the same `isolationKey` share a visibility
   * island; bindings with different keys cannot shadow each other.
   */
  isolationKey: number;
  /**
   * Type of the RHS expression at this write site, inferred statically
   * when possible.  Uses the same prefix convention as `writePrefix`:
   *   `'#'`  =  numeric value
   *   `'$'`  =  string value
   *   `'%'`  =  tuple value
   *
   * Absent when the RHS type cannot be determined statically (complex
   * expression, user-function call, etc.).
   * Compared against `writePrefix` by the `typeMismatch` diagnostic.
   */
  rhsTypePrefix?: TypePrefix;
  /**
   * True when the RHS is a variable without a prefix (`$y = x`): in 5.9.6
   * its value has whatever type it was given, so `rhsTypePrefix` says
   * only what 5.9.5 reads.
   */
  untypedRhs?: true;
  /**
   * Compound assignment operator used at this write site (`+=`, `-=`,
   * `*=`, `/=`).  Absent for plain `=` assignments, `local` writes,
   * and side-effect writes (`setvar`, `scanstr`, …).  Consumed by the
   * `typeMismatch` diagnostic to apply the per-operator type rules.
   */
  compoundOp?: CompoundOp;
}

/**
 * Per-location symbol table. Built from a tree-sitter parse of one location.
 */
export interface PrefixWarning {
  loc: SymbolLocation;
  funcName: string;
  prefix: string;
  validPrefixes: string;
}

/** A system variable written with a prefix of another type than it holds (`$usehtml`, `fname`). */
export interface SystemVariablePrefixWarning {
  loc: SymbolLocation;
  /** As written, without the prefix. */
  varName: string;
  /** As written: '' for none. */
  prefix: string;
  /** What the variable holds: '#' a number, '$' text. */
  valueType: '#' | '$';
}

/**
 * Warning for a built-in statement/function called with the wrong
 * number of positional arguments.  The range covers the call's name
 * token (so the squiggle attaches to the keyword, not the args).
 */
export interface ArgCountWarning {
  loc: SymbolLocation;
  /** Lowercase name of the builtin. */
  name: string;
  /** 'statement' or 'function' — used for the diagnostic message. */
  kind: 'statement' | 'function';
  /** Actual number of positional arguments at the call site. */
  actual: number;
  /** Minimum expected (always set). */
  min: number;
  /** Maximum expected; undefined for variadic builtins. */
  max?: number;
}

/**
 * A construct that only some syntax versions have: new in 5.9.6
 * (`?`, INSVAR, ARRKEY, unary plus, a tab before ` _`, `@ name`), newer than
 * 5.7 (LOCAL, LOOP, tuples, `%`, `@name`, several values at once, ELSEIF on
 * the line of its IF), one 5.7 reads otherwise (a comment after the `:` of a
 * multi-line IF, ACT, ELSEIF or ELSE), or a name that 5.9.6 splits (`a\b`:
 * `\ ; ^ @ ?` end a name there) or reserves (`alias`). The fields of
 * records are 5.9.6's too (`r.x`, `[x: 1]`), and an index after a field
 * isn't (`a.b[0]`); `a.b` is one name to older players (`dottedName`),
 * which the analysis reads as 5.9.6 does. Recorded whatever the version;
 * the `unsupportedSyntax` diagnostic picks those to report.
 */
export interface SyntaxFeatureUse {
  loc: SymbolLocation;
  feature: 'undefinedValue' | 'builtin' | 'unaryPlus' | 'tabContinuation' | 'spaceAfterAt' | 'nameDelimiter' | 'reservedName'
    | 'tuple' | 'multipleAssignment' | 'tuplePrefix' | 'userFunctionCall' | 'multipleIndex' | 'inlineElseif'
    | 'commentAfterColon' | 'fieldAccess' | 'recordField' | 'fieldIndex' | 'dottedName';
  /**
   * The builtin's lower-case name, `@` or `@@`, the name 5.9.6 splits or
   * reserves, the keyword (`if`, `act`, `elseif`, `else`) a comment follows,
   * or the name with dots (`a.b`, `$a.b.c`).
   */
  name?: string;
  /** A builtin statement written without arguments. */
  bare?: true;
}

/**
 * Warning for a deprecated/outdated built-in statement or function
 * (e.g. ADDQST, replaced by INCLIB).  The range covers the call's
 * name token.
 */
export interface DeprecationWarning {
  loc: SymbolLocation;
  /** Lowercase name of the deprecated builtin. */
  name: string;
  /** Lowercase name of the modern replacement. */
  replacement: string;
  /** 'statement' or 'function'. */
  kind: 'statement' | 'function';
}

/**
 * Code of a multi-line IF that QSP accepts but never runs (the same in
 * 5.7, 5.9.5 and 5.9.6). After a one-line ELSEIF or ELSE it goes on at the
 * next branch or END, and it never reaches a branch after an ELSE.
 */
export interface SkippedCode {
  loc: SymbolLocation;
  /**
   * `lines` after a one-line branch; a `branch` after an ELSE; the
   * one-line `elseIf` (`else if x: …`, an ELSE whose body is an inline IF)
   * that the branches below it come after.
   */
  kind: 'lines' | 'branch' | 'elseIf';
  /** What it comes after: a one-line ELSEIF, an ELSE, or a one-line `else if`. */
  after: 'elseif' | 'else' | 'elseIf';
}

/**
 * An assignment of several names or values that doesn't do what it seems
 * to: QSP gives the values to the names in order (`local i, j = 0, 1`), and
 * a `=` among the values is a comparison. Written as in C
 * (`local i, j, k = 0, z = 1`), names are left empty or a value is compared.
 */
export interface AssignmentMismatch {
  loc: SymbolLocation;
  /**
   * `comparison`: the `name = value` among the values; `missingValues`: the
   * names left without a value; `extraValues`: the values the last name takes
   * together.
   */
  kind: 'comparison' | 'missingValues' | 'extraValues';
  /** How many names and values the statement has (a tuple literal value counts its elements). */
  names: number;
  values: number;
  /**
   * `comparison`: the comparison as written; `missingValues`: the names
   * without a value; `extraValues`: the last name.
   */
  text: string[];
  /** `local`, `set`, `let`, or '' for a bare assignment, to write the example with. */
  keyword: string;
}

/**
 * One entry in the document-wide `globalBindings` index — pairs a
 * binding site with the location it lives in.
 */
export interface GlobalBindingEntry {
  locationName: string;
  binding: VariableBinding;
}
