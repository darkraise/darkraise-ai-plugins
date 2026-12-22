# Long and approved commands

For dforge:using-dforge's "Nobody waits for a long command".

## The limit

45 minutes: on Claude Code an hour's silence costs the session its prompt cache. A
server gets none, nor does a long job that a limit would throw away. The command
carries it itself:

- bash, Git Bash on Windows too; `-k` ends what does not listen to the first signal:
  `timeout -k 10 45m gh run watch …`
- PowerShell, whose `timeout` is another program:
  `$j = Start-Job { cd $using:PWD; gh run watch … *> <file>; $LASTEXITCODE }; if (Wait-Job $j -Timeout 2700) { exit (Receive-Job $j) } else { Stop-Job $j; exit 124 }`
- macOS, which has perl and no `timeout`:
  `perl -e '$t=shift; $p=fork//die; if(!$p){setpgrp; exec @ARGV or die} $SIG{$_}=sub{kill TERM=>-$p; sleep 5; kill KILL=>-$p; exit 124} for ALRM,TERM,INT,HUP; alarm $t; waitpid $p,0; exit($?&127 ? 128+($?&127) : $?>>8)' 2700 gh run watch …`

One that was cut off ends with the code 124, or 137 after force. Look why it hung,
and start it again twice at most. Then tell the owner what hangs; in an auto run that
is an item (dforge:handoff's deferred.md).

## What it says

- A gate writes into a file under the work's `evidence/`: `<command> > <file> 2>&1`.
  The exit code stays its own, and you read the end of the file, not the whole.
- Give each call a description of a few words: the cockpit shows that.

## An approved one

A line of the plan's `## Approvals` runs alone and word for word. With a limit before
it or a file behind it, it is another command, which the cockpit refuses in a run:
what it needs of the two stands in the line when the owner approves it.
