// Writes firestore.rules from firestore.rules.template, filling in the owner email from .env.local
// (VITE_OWNER_EMAIL). The generated file is git-ignored so the email never lands in the repo.
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const env = await readFile(path.join(root, '.env.local'), 'utf8').catch(() => '')
const owner = process.env.VITE_OWNER_EMAIL || env.match(/^VITE_OWNER_EMAIL=(.+)$/m)?.[1]?.trim()

if (!owner || !/^[^@\s'"]+@[^@\s'"]+$/.test(owner)) {
  console.error('Set VITE_OWNER_EMAIL=you@example.com in .env.local first (see .env.example).')
  process.exit(1)
}

const template = await readFile(path.join(root, 'firestore.rules.template'), 'utf8')
await writeFile(path.join(root, 'firestore.rules'), template.replace('__OWNER_EMAIL__', owner))
console.log('firestore.rules written')
