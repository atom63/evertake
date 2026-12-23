// Prints `tag=<dist-tag>` for the version in package.json, or `tag=` when it is already public there (publish.yml).
//
// `latest` is what a plain `npx evertake` installs. Until there is a stable release it follows the betas; after
// that, a prerelease goes to `beta`. `changeset publish` can't decide this: npm's own `0.0.0-stage` placeholder
// makes it think a stable version exists, and it would leave `latest` on the first beta.
import { readFileSync } from 'node:fs'

const { name, version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const response = await fetch(`https://registry.npmjs.org/${name}`)
if (!response.ok) throw new Error(`npm registry answered ${response.status} for ${name}`)
const { versions, 'dist-tags': tags } = await response.json()

const isPrerelease = (v) => v.includes('-')
let tag = isPrerelease(version) && !isPrerelease(tags.latest) ? 'beta' : 'latest'
if (versions[version]) tag = ''
console.error(tag ? `Publishing ${name}@${version} as ${tag}` : `${name}@${version} is already on npm`)
console.log(`tag=${tag}`)
