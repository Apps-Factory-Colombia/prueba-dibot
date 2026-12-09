import { spawn } from 'node:child_process'
import { resolve } from 'node:path'

const task = process.argv[2]
if (task !== 'assembleRelease' && task !== 'bundleRelease') {
  throw new Error('Indica assembleRelease o bundleRelease.')
}

const windows = process.platform === 'win32'
const executable = windows ? 'gradlew.bat' : './gradlew'
const child = spawn(executable, [task], {
  cwd: resolve('android'),
  stdio: 'inherit',
  windowsHide: true,
  shell: windows,
})

child.once('error', (error) => {
  console.error(error.message)
  process.exitCode = 1
})
child.once('exit', (code) => {
  process.exitCode = code ?? 1
})
