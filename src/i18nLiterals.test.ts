import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import ts from 'typescript'

const scriptKinds: Record<string, ts.ScriptKind> = {
    '.js': ts.ScriptKind.JS,
    '.jsx': ts.ScriptKind.JSX,
    '.ts': ts.ScriptKind.TS,
    '.tsx': ts.ScriptKind.TSX,
}

/**
 * The calls `d2-app-scripts i18n extract` takes a key from, as
 * i18next-scanner's `parseFuncFromString` matches them in a file's text: a
 * call of `i18next.t` or `i18n.t` in any letter case whose first argument is
 * a quoted string, optionally followed by a second, and then a comma or the
 * closing parenthesis. The look-behind stands for the scanner's leading
 * `(?:^\s*)|[^a-zA-Z0-9_]`, which consumes the character.
 */
const quoted =
    '[\\r\\n\\s]*(`(?:[^`\\\\]|\\\\(?:.|$))*`|"(?:[^"\\\\]|\\\\(?:.|$))*"|\'(?:[^\'\\\\]|\\\\(?:.|$))*\')[\\r\\n\\s]*'
const extractedCall = new RegExp(
    `(?<![a-zA-Z0-9_])(?:i18next\\.t|i18n\\.t)\\(${quoted}(?:,${quoted})?[,)]`,
    'gim'
)

interface ExtractionParser {
    error: (...args: unknown[]) => void
    parseFuncFromString: (content: string) => ExtractionParser
    get: () => Record<string, Record<string, Record<string, string>>>
}

/**
 * i18next-scanner's parser as `@dhis2/cli-app-scripts` loads it, so the guard
 * runs the extractor's own copy, with the i18next its plural forms come from.
 */
const { Parser } = createRequire(
    createRequire(__filename).resolve('@dhis2/cli-app-scripts')
)('i18next-scanner') as {
    Parser: new (options: object) => ExtractionParser
}

/**
 * The entries `d2-app-scripts i18n extract` takes from `source`, named as
 * i18next names them (`key`, `key_plural`, `key_context`), with their
 * English texts. The options are those of the extractor's
 * `cli/src/lib/i18n/extract.js`, which does not export them.
 */
const extractedEntries = (source: string): Record<string, string> => {
    const parser = new Parser({
        keepRemoved: false,
        keySeparator: false,
        sort: true,
        defaultValue: (
            _lng: string,
            _ns: string,
            key: string,
            options: { defaultValue?: string }
        ) => (options.defaultValue ? options.defaultValue : key),
    })
    // The scanner logs options it cannot parse without naming the file; the
    // guard reports what they cost, at the call.
    parser.error = () => undefined
    return parser.parseFuncFromString(source).get().en?.translation ?? {}
}

const isSingleLiteral = (
    node: ts.Node | undefined
): node is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral =>
    node !== undefined &&
    (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))

const optionName = (
    property: ts.ObjectLiteralElementLike
): string | undefined => {
    const name = property.name
    if (name === undefined) {
        return undefined
    }
    if (ts.isIdentifier(name) || ts.isStringLiteral(name)) {
        return name.text
    }
    return ts.isComputedPropertyName(name) && isSingleLiteral(name.expression)
        ? name.expression.text
        : undefined
}

const literalValue = (
    property: ts.ObjectLiteralElementLike | undefined
): string | undefined =>
    property !== undefined &&
    ts.isPropertyAssignment(property) &&
    isSingleLiteral(property.initializer)
        ? property.initializer.text
        : undefined

/** The expression a type assertion, `!`, or parentheses wrap. */
const unwrapped = (node: ts.Expression): ts.Expression =>
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isTypeAssertionExpression(node) ||
    ts.isNonNullExpression(node)
        ? unwrapped(node.expression)
        : node

/** A template entry one call expects, with its English text. */
interface ExpectedEntry {
    /** The call, as `file:line`. */
    site: string
    entry: string
    text: string
}

/** What {@link fileDefects} finds in one file. */
interface FileExtraction {
    /** `file:line` with the reason, for cases 1 to 8 of {@link templateDefects}. */
    defects: string[]
    /** The entries each call in the file expects, for case 9. */
    expected: ExpectedEntry[]
}

/**
 * Returns `file:line` with the reason for every place in `files` that
 * keeps a translatable string, one of its plural forms, or its English text
 * out of `i18n/en.pot`, or puts a string there that no code shows.
 *
 * `d2-app-scripts i18n extract` (i18next-scanner) reads every `.js`, `.jsx`,
 * `.ts`, and `.tsx` file as text, comments and test files included, takes
 * the calls {@link extractedCall} matches, and parses the options object
 * that follows a call's key as JavaScript. The runtime (`@dhis2/d2-i18n`)
 * shows the English key wherever the template has no entry. So:
 *  1. a key that is no single literal (a concatenation, a template with
 *     substitutions, a variable) never reaches the template;
 *  2. a key with a colon never reaches it either: the extractor leaves the
 *     scanner's `nsSeparator` at `:`, files the text before the colon as a
 *     namespace, and drops the key, while the runtime has no namespace
 *     separator;
 *  3. an `ns` option names a namespace the extractor does not write, so its
 *     key is dropped too;
 *  4. a `context` option whose value is no single literal yields the wrong
 *     context entry or none: the scanner joins a template's literal parts
 *     without its substitutions and reads any other expression as empty, so
 *     the runtime falls back to the key without context;
 *  5. a `count` option without `defaultValue_plural` gives English one text
 *     at every number;
 *  6. options the scanner cannot read lose what they carry: syntax that only
 *     TypeScript knows (`n as number`, `rows!.length`, `satisfies`, an
 *     angle-bracket assertion) drops every option of the call, and a quoted
 *     or computed option name (`'count': n`) drops that option, so a plural
 *     form, a context entry, or an English text goes missing;
 *  7. a quoted call in a comment or a string puts its text into the
 *     template although no code translates it;
 *  8. a call written otherwise than `i18n.t(` or `i18next.t(` (optional
 *     chaining, a line break, comment, or type argument inside it, a space
 *     before the parenthesis) never reaches the template, since the scanner
 *     finds calls by that text;
 *  9. calls that give one entry different English texts all show one of
 *     them: the extractor reads all files with one parser, in which the
 *     first call to file an entry keeps its text and later ones change
 *     nothing, so every call with another text shows the wrong English.
 *     The contexts of one key share its English text as well: the extractor
 *     files a call with a context under the key alone too (i18next-scanner's
 *     `contextFallback`, which it leaves on), and i18next looks the key up
 *     with the context and then without it in one language before it moves
 *     to the next, so a language that translates the key but not one of its
 *     contexts shows that context the text of another.
 * The entries a call expects are those that a call with a literal key, and
 * no defect of cases 1 to 4, implies: the key with its English text, each
 * literal context's entry, and, with `count`, each entry's plural form with
 * the English plural. The options are read only from an object literal, as
 * the scanner reads them. Case 6 is found by running the extractor's own
 * parser over each file alone and requiring the entries each of its calls
 * expects, which a conflict of case 9 within one file also fails at the
 * later call. Case 9 compares the entries the calls of all `files` expect
 * and reports every call whose text for an entry differs from another
 * call's, naming the first call, in the order of `files`, to give each other
 * text, without saying which text the template keeps, since that depends on
 * the order in which the extractor reads the files.
 */
const templateDefects = (
    files: readonly { name: string; source: string }[]
): string[] => {
    const extractions = files.map(({ name, source }) =>
        fileDefects(name, source)
    )
    return [
        ...extractions.flatMap(({ defects }) => defects),
        ...conflictingTexts(extractions.flatMap(({ expected }) => expected)),
    ]
}

/**
 * Every call in `expected` whose text for an entry differs from the text
 * another call gives it, with the first call to give each other text.
 */
const conflictingTexts = (expected: readonly ExpectedEntry[]): string[] => {
    const byEntry = new Map<string, ExpectedEntry[]>()
    for (const item of expected) {
        byEntry.set(item.entry, [...(byEntry.get(item.entry) ?? []), item])
    }
    return expected.flatMap(({ site, entry, text }) => {
        const others = new Map<string, string>()
        for (const other of byEntry.get(entry) ?? []) {
            if (other.text !== text && !others.has(other.text)) {
                others.set(other.text, other.site)
            }
        }
        return [...others].map(
            ([otherText, otherSite]) =>
                `${site} gives ${JSON.stringify(entry)} the text ${JSON.stringify(text)}, where ${otherSite} gives ${JSON.stringify(otherText)}`
        )
    })
}

/**
 * The defects of cases 1 to 8 of {@link templateDefects} in one file, and
 * the entries its calls expect.
 */
const fileDefects = (fileName: string, source: string): FileExtraction => {
    const file = ts.createSourceFile(
        fileName,
        source,
        ts.ScriptTarget.Latest,
        true,
        scriptKinds[path.extname(fileName)] ?? ts.ScriptKind.TS
    )
    const defects: string[] = []
    const expectedEntries: ExpectedEntry[] = []
    const calls = new Set<number>()
    let extracted: Record<string, string> | undefined
    const siteOf = (position: number): string =>
        `${fileName}:${file.getLineAndCharacterOfPosition(position).line + 1}`
    const at = (position: number, reason: string): void => {
        defects.push(`${siteOf(position)} ${reason}`)
    }
    const visit = (node: ts.Node): void => {
        if (
            ts.isCallExpression(node) &&
            ts.isPropertyAccessExpression(node.expression) &&
            node.expression.name.text === 't' &&
            ts.isIdentifier(node.expression.expression) &&
            /^(?:i18next|i18n)$/i.test(node.expression.expression.text)
        ) {
            calls.add(node.expression.getStart(file))
            const start = node.getStart(file)
            if (
                !/^(?:i18next|i18n)\.t$/i.test(node.expression.getText(file)) ||
                source.charAt(node.expression.end) !== '('
            ) {
                at(start, 'call the extractor cannot see')
                ts.forEachChild(node, visit)
                return
            }
            const [key, second, third] = node.arguments
            const defaultArgument = isSingleLiteral(second)
                ? second.text
                : undefined
            const optionsArgument =
                defaultArgument === undefined ? second : third
            const options =
                optionsArgument !== undefined
                    ? unwrapped(optionsArgument)
                    : undefined
            const properties = new Map(
                options !== undefined && ts.isObjectLiteralExpression(options)
                    ? options.properties.map((p) => [optionName(p), p])
                    : []
            )
            const keyText = isSingleLiteral(key) ? key.text : undefined
            if (keyText === undefined) {
                at(start, 'key is no single literal')
            } else if (keyText.includes(':')) {
                at(start, 'colon in the key')
            }
            const namespaced = properties.has('ns')
            if (namespaced) {
                at(start, 'ns option')
            }
            const context = properties.get('context')
            const contextText = literalValue(context)
            const contextUnread = context !== undefined && contextText === undefined
            if (contextUnread) {
                at(start, 'context is no single literal')
            }
            const plural = properties.has('count')
            if (plural && !properties.has('defaultValue_plural')) {
                at(start, 'count without defaultValue_plural')
            }
            if (
                keyText !== undefined &&
                !keyText.includes(':') &&
                !namespaced &&
                !contextUnread
            ) {
                const singular =
                    (defaultArgument ??
                        literalValue(properties.get('defaultValue'))) ||
                    keyText
                const pluralText =
                    literalValue(properties.get('defaultValue_plural')) ??
                    singular
                const bases = contextText
                    ? [keyText, `${keyText}_${contextText}`]
                    : [keyText]
                const expected = bases.flatMap((base): [string, string][] =>
                    plural
                        ? [
                              [base, singular],
                              [`${base}_plural`, pluralText],
                          ]
                        : [[base, singular]]
                )
                const site = siteOf(start)
                expectedEntries.push(
                    ...expected.map(([entry, text]) => ({ site, entry, text }))
                )
                extracted ??= extractedEntries(source)
                for (const [entry, text] of expected) {
                    const actual = Object.hasOwn(extracted, entry)
                        ? extracted[entry]
                        : undefined
                    if (actual === undefined) {
                        at(start, `the extractor drops ${JSON.stringify(entry)}`)
                    } else if (actual !== text) {
                        at(
                            start,
                            `the extractor gives ${JSON.stringify(entry)} the text ${JSON.stringify(actual)}`
                        )
                    }
                }
            }
        }
        ts.forEachChild(node, visit)
    }
    visit(file)
    for (const match of source.matchAll(extractedCall)) {
        if (match.index !== undefined && !calls.has(match.index)) {
            at(match.index, 'quoted call outside the code')
        }
    }
    return { defects, expected: expectedEntries }
}

const sourceFiles = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) {
            return entry.name === 'locales' ? [] : sourceFiles(full)
        }
        return path.extname(entry.name) in scriptKinds ? [full] : []
    })

describe('translatable strings', () => {
    it('flags every way a string escapes the template or enters it unused', () => {
        // The extractor reads this file too: a call spelled out here would put
        // the sample's strings into the template.
        const t = ['i18n', 't'].join('.')
        const upper = ['I18N', 't'].join('.')
        const long = ['i18next', 't'].join('.')
        const sample = [
            `${t}('One literal.')`,
            `${t}(\`A template without substitutions.\`)`,
            `${t}('{{count}} items', { count: 2, defaultValue_plural: 'Items' })`,
            `${t}('Open', { context: 'verb' })`,
            `${t}('{{count}} files', { count: n, defaultValue_plural: 'Files' } as Options)`,
            `${t}('Close', 'Close the dialogue')`,
            `${t}('Two ' + 'literals.')`,
            `${t}(\`A \${template}.\`)`,
            `${t}(key)`,
            `${t}('Error: too large')`,
            `${t}('Elsewhere', { ns: 'other' })`,
            `${t}('Open', { context: mood })`,
            `${t}('Open', { context: \`v\${mood}\` })`,
            `${t}('{{count}} alone', { count: n })`,
            `${t}('{{count}} cast', { count: n as number, defaultValue_plural: 'Casts' })`,
            `${t}('{{count}} rows', { count: rows!.length, defaultValue_plural: 'Rows' })`,
            `${t}('{{count}} quoted', { 'count': n, defaultValue_plural: 'Quoted' })`,
            `${t}('{{count}} computed', { ['count']: n, defaultValue_plural: 'Computed' })`,
            `${t}('{{count}} asserted', { count: <number>n, defaultValue_plural: 'Asserted' })`,
            `${t}('{{count}} late', { count: n, 'defaultValue_plural': 'Late' })`,
            `${t}('Shut', { context: 'verb', mood: m satisfies Mood })`,
            `// ${t}('In a comment.')`,
            `const quoted = "${t}('In a string.')"`,
            `/** ${long}('In a doc comment.') */`,
            `// ${upper}('In capitals.')`,
            `// ${t}('Not ' + extracted)`,
            `i18n?.t('Optional chain')`,
            `i18n\n    .t('Split over lines')`,
            `i18n /* x */.t('Commented')`,
            `${t} ('Spaced')`,
        ].join('\n')

        expect(templateDefects([{ name: 'sample.ts', source: sample }])).toEqual([
            'sample.ts:7 key is no single literal',
            'sample.ts:8 key is no single literal',
            'sample.ts:9 key is no single literal',
            'sample.ts:10 colon in the key',
            'sample.ts:11 ns option',
            'sample.ts:12 context is no single literal',
            'sample.ts:13 context is no single literal',
            'sample.ts:14 count without defaultValue_plural',
            'sample.ts:15 the extractor drops "{{count}} cast_plural"',
            'sample.ts:16 the extractor drops "{{count}} rows_plural"',
            'sample.ts:17 the extractor drops "{{count}} quoted_plural"',
            'sample.ts:18 the extractor drops "{{count}} computed_plural"',
            'sample.ts:19 the extractor drops "{{count}} asserted_plural"',
            'sample.ts:20 the extractor gives "{{count}} late_plural" the text "{{count}} late"',
            'sample.ts:21 the extractor drops "Shut_verb"',
            'sample.ts:27 call the extractor cannot see',
            'sample.ts:28 call the extractor cannot see',
            'sample.ts:30 call the extractor cannot see',
            'sample.ts:31 call the extractor cannot see',
            'sample.ts:22 quoted call outside the code',
            'sample.ts:23 quoted call outside the code',
            'sample.ts:24 quoted call outside the code',
            'sample.ts:25 quoted call outside the code',
        ])

        const units = (plural: string): string =>
            `${t}('{{count}} units', { count: n, defaultValue: '{{count}} unit', defaultValue_plural: '${plural}' })`
        const first = [
            `${t}('Save')`,
            units('{{count}} units'),
            `${t}('Cancel')`,
            `${t}('Partner', { context: 'site', defaultValue: 'Partner site' })`,
        ].join('\n')
        const second = [
            `${t}('Cancel')`,
            `${t}('Save', 'Save the report')`,
            units('{{count}} departments'),
            `${t}('Partner', { context: 'person', defaultValue: 'Contact person' })`,
        ].join('\n')

        expect(
            templateDefects([
                { name: 'first.ts', source: first },
                { name: 'second.ts', source: second },
            ])
        ).toEqual([
            'first.ts:1 gives "Save" the text "Save", where second.ts:2 gives "Save the report"',
            'first.ts:2 gives "{{count}} units_plural" the text "{{count}} units", where second.ts:3 gives "{{count}} departments"',
            'first.ts:4 gives "Partner" the text "Partner site", where second.ts:4 gives "Contact person"',
            'second.ts:2 gives "Save" the text "Save the report", where first.ts:1 gives "Save"',
            'second.ts:3 gives "{{count}} units_plural" the text "{{count}} departments", where first.ts:2 gives "{{count}} units"',
            'second.ts:4 gives "Partner" the text "Contact person", where first.ts:4 gives "Partner site"',
        ])
    })

    it('finds none of them in src', () => {
        const root = __dirname
        const defects = templateDefects(
            sourceFiles(root).map((file) => ({
                name: path.relative(root, file).split(path.sep).join('/'),
                source: fs.readFileSync(file, 'utf8'),
            }))
        )

        expect(defects).toEqual([])
    })
})
