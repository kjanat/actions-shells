$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$global:LASTEXITCODE = 0

try {
	& $args[0]
	if (-not $? -and $LASTEXITCODE -eq 0) { exit 1 }
	exit $LASTEXITCODE
}
catch {
	[Console]::Error.WriteLine($_.ToString())
	if ($_.Exception -is [System.Management.Automation.NativeCommandExitException]) {
		exit $_.Exception.ExitCode
	}
	exit 1
}
