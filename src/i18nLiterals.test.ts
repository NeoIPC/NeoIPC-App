import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'

/**
 * Returns `file:line` with the reason for every place in `source` that
 * keeps a translatable string out of `i18n/en.pot`, or puts one there that
 * no code shows.
 *
 * `d2-app-scripts i18n extract` (i18next-scanner) reads every file as text
 * and takes the first argument of each call of `i18n.t` whose first
 * argument is a quoted literal, comments and test files included. So:
 *  1. a key that is no single literal (a concatenation, a template with
 *     substitutions, a variable) never reaches the template, and the app
 *     shows the string in English;
 *  2. a key whose options carry `count` or `context` is filed under plural
 *     or context suffixes, which the extraction leaves out, so it never
 *     reaches the template either;
 *  3. a quoted call in a comment or a string puts its text into the
 *     template although no code translates it.
 */
const extractionDefects = (fileName: string, source: string): string[] => {
    const file = ts.createSourceFile(
        fileName,
        source,
        ts.ScriptTarget.Latest,
        true,
        fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    )
    const found: string[] = []
    const calls = new Set<number>()
    const at = (position: number, reason: string): void => {
        const { line } = file.getLineAndCharacterOfPosition(position)
        found.push(`${fileName}:${line + 1} ${reason}`)
    }
    const visit = (node: ts.Node): void => {
        if (
            ts.isCallExpression(node) &&
            ts.isPropertyAccessExpression(node.expression) &&
            node.expression.expression.getText(file) === 'i18n' &&
            node.expression.name.text === 't'
        ) {
            calls.add(node.expression.getStart(file))
            const [key, options] = node.arguments
            if (
                !key ||
                !(
                    ts.isStringLiteral(key) ||
                    ts.isNoSubstitutionTemplateLiteral(key)
                )
            ) {
                at(node.getStart(file), 'key is no single literal')
            }
            if (
                options &&
                ts.isObjectLiteralExpression(options) &&
                options.properties.some(
                    (p) =>
                        p.name !== undefined &&
                        ['count', 'context'].includes(p.name.getText(file))
                )
            ) {
                at(node.getStart(file), 'count or context option')
            }
        }
        ts.forEachChild(node, visit)
    }
    visit(file)
    for (const match of source.matchAll(/i18n\.t\(\s*['"`]/g)) {
        if (match.index !== undefined && !calls.has(match.index)) {
            at(match.index, 'quoted call outside the code')
        }
    }
    return found
}

const sourceFiles = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) {
            return entry.name === 'locales' ? [] : sourceFiles(full)
        }
        return /\.tsx?$/.test(entry.name) ? [full] : []
    })

describe('translatable strings', () => {
    it('flags every way a string escapes the template or enters it unused', () => {
        // The extractor reads this file too: a call spelt out here would put
        // the sample's strings into the template.
        const t = ['i18n', 't'].join('.')
        const sample = [
            `${t}('One literal.')`,
            `${t}(\`A template without substitutions.\`)`,
            `${t}('Two ' + 'literals.')`,
            `${t}(\`A \${template}.\`)`,
            `${t}(key)`,
            `${t}('{{count}} items', { count: 2 })`,
            `${t}('{{number}} items', { number: 2 })`,
            `// ${t}('In a comment.')`,
            `const quoted = "${t}('In a string.')"`,
        ].join('\n')

        expect(extractionDefects('sample.ts', sample)).toEqual([
            'sample.ts:3 key is no single literal',
            'sample.ts:4 key is no single literal',
            'sample.ts:5 key is no single literal',
            'sample.ts:6 count or context option',
            'sample.ts:8 quoted call outside the code',
            'sample.ts:9 quoted call outside the code',
        ])
    })

    it('finds none of them in src', () => {
        const root = __dirname
        const defects = sourceFiles(root).flatMap((file) =>
            extractionDefects(
                path.relative(root, file).split(path.sep).join('/'),
                fs.readFileSync(file, 'utf8')
            )
        )

        expect(defects).toEqual([])
    })
})
