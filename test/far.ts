// Another computer, for tests: a stand-in for ssh that runs everything here in a folder of its own, and stand-ins for Slurm.
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** down: no connection. cut: the connection breaks after a command that contains this has done its work. closed: it lets nobody in. */
export function there() {
  const dir = mkdtempSync(join(tmpdir(), 'trellis-far-')), bin = join(dir, 'bin'), home = join(dir, 'home'), put = (f: string, text: string) => { writeFileSync(join(bin, f), text); chmodSync(join(bin, f), 0o755); }; mkdirSync(bin); mkdirSync(home); mkdirSync(join(dir, 'q'));
  put('ssh', `#!/bin/sh
D='${dir}'; while [ "$1" != "--" ]; do shift; done; shift; host=$1; shift; echo "$host" >> "$D/calls"
[ -f "$D/down" ] && { echo "ssh: connect to host $host port 22: Operation timed out" >&2; exit 255; }
[ -f "$D/closed" ] && { echo "$host: Permission denied (publickey)." >&2; exit 255; }
echo "Welcome to $host. Be nice."
cat > "$D/in.$$"; HOME='${home}' PATH="${bin}:$PATH" sh -c "$*" < "$D/in.$$"; code=$?
if [ -f "$D/cut" ] && grep -q "$(cat "$D/cut")" "$D/in.$$"; then rm "$D/cut" "$D/in.$$"; echo "Connection reset" >&2; exit 255; fi; rm "$D/in.$$"; exit $code
`);
  // a Slurm that starts a job as soon as the file "free" is there
  put('sbatch', `#!/bin/sh
D='${dir}/q'; n=$(( $(ls "$D" | grep -c '^job-') + 101 )); name=$(sed -n 's/^#SBATCH --job-name=//p' job.sh); echo "$name" > "$D/job-$n"; echo "$n;far"
( while [ ! -f '${dir}/free' ]; do [ -f "$D/end-$n" ] && exit; sleep 0.05; done; sh job.sh > job.txt 2>&1 & echo $! > "$D/pid-$n"; wait $!; touch "$D/end-$n" ) > /dev/null 2>&1 &
`);
  put('squeue', `#!/bin/sh
D='${dir}/q'; for f in "$D"/job-*; do [ -f "$f" ] || continue; n=\${f##*-}; [ -f "$D/end-$n" ] && continue; s=PENDING; [ -f "$D/pid-$n" ] && s=RUNNING; case "$*" in *%j*) echo "$n $(cat "$f")";; *) echo "$n $s";; esac; done
`);
  put('scancel', `#!/bin/sh
D='${dir}/q'; for a in "$@"; do n=$a; done; [ -f "$D/pid-$n" ] && kill -TERM "$(cat "$D/pid-$n")" 2>/dev/null; [ -f "$D/pid-$n" ] || touch "$D/end-$n"
`);
  put('sacct', '#!/bin/sh\nexit 0\n'); process.env.TRELLIS_SSH = join(bin, 'ssh');
  const flag = (f: string, text = '') => writeFileSync(join(dir, f), text); return { dir, home, flag, up: () => rmSync(join(dir, 'down'), { force: true }), jobs: () => readdirSync(join(dir, 'q')).filter((f) => f.startsWith('job-')).length, runs: () => (existsSync(join(home, 'trellis-runs')) ? readdirSync(join(home, 'trellis-runs')) : []) };
}
