if ($PSVersionTable.PSVersion -lt [version]'7.4') {
	throw 'actions-shell pwsh requires PowerShell 7.4 or newer'
}
