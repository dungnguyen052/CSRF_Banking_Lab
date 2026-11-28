import { fileURLToPath } from 'node:url'
import { openDatabase, resetDemo } from '../server/database.ts'

const path = fileURLToPath(new URL('../data/banking.sqlite', import.meta.url))
const database = openDatabase(path)

try {
  resetDemo(database)
  console.log(`Demo database restored at ${path}`)
} finally {
  database.close()
}
