import { execFile } from 'node:child_process'
import { homedir } from 'node:os'

// Running commands in Docker, for users who have it: each command gets a container of its own, made for it and removed after it.
// It sees the project folder and nothing else of the computer. The internet stays reachable.

// Has Node, Python and Git.
export const DEFAULT_IMAGE = 'node:24'

// A name such as node:24 or ghcr.io/org/image:tag. It cannot start with a dash, so it is never read as an option.
export const isImage = (name: string): boolean => /^[a-z0-9][\w./:@-]{0,254}$/i.test(name)

// linux: ready. windows: Docker is set to Windows containers, which these images do not run on.
export type DockerState = 'linux' | 'windows' | 'stopped' | 'missing'

// Never run from the project folder: Windows looks there first, and a project could bring its own docker.exe.
export const dockerOptions = { cwd: homedir(), windowsHide: true }

const docker = (...args: string[]): Promise<{ code: unknown; text: string }> =>
  new Promise((resolve) =>
    execFile('docker', args, { ...dockerOptions, timeout: 15_000 }, (error, stdout) => resolve({ code: error ? (error.code ?? -1) : 0, text: stdout.trim() }))
  )

export async function dockerState(): Promise<DockerState> {
  const { code, text } = await docker('version', '--format', '{{.Server.Os}}')
  if (code === 'ENOENT') return 'missing'
  if (code !== 0) return 'stopped'
  return text === 'windows' ? 'windows' : 'linux'
}

export const hasImage = async (image: string): Promise<boolean> => (await docker('image', 'inspect', '--format', 'found', image)).code === 0

export const dockerProblem: Record<DockerState, string> = {
  linux: '',
  windows: 'Docker is set to Windows containers. Switch it to Linux containers in the Docker menu.',
  stopped: 'Docker is not running. Start Docker Desktop.',
  missing: 'Docker is not installed on this computer.'
}

// The rights a container starts with are taken away, except those that installing packages in the project needs.
export function dockerRun({ name, image, folder, command, port }: { name: string; image: string; folder: string; command: string; port?: number }): string[] {
  return [
    ...['run', '--rm', '--init', '--name', name],
    ...['--cap-drop', 'ALL', '--cap-add', 'CHOWN', '--cap-add', 'DAC_OVERRIDE', '--cap-add', 'FOWNER'],
    ...['--security-opt', 'no-new-privileges', '--pids-limit', '1024'],
    ...['--volume', `${folder}:/work`, '--workdir', '/work', '--env', 'FORCE_COLOR=1'],
    // Only for this computer, not for others on the network.
    ...(port ? ['--publish', `127.0.0.1:${port}:${port}`] : []),
    ...['--entrypoint', 'sh', image, '-c', command]
  ]
}

export const dockerGuidance = (image: string): string =>
  `The user runs your commands in Docker, not on their computer. Each run_command gets a new Linux container from the image ${image}, with sh instead of PowerShell. ` +
  'The project folder is /work, where the command starts; use relative paths. Only what is in it stays: anything installed elsewhere is gone at the next command, ' +
  'so install into the project or in the same command. Packages the user installed on Windows may not work in Linux. ' +
  'A web server has to listen on 0.0.0.0, and needs port to be reachable at http://localhost:<port>.'
