function Invoke-HearthSigning([scriptblock]$Action) {
 $signingRoot=Join-Path $PSScriptRoot 'private-signing'
 $key=Join-Path $signingRoot 'hearth.p12'
 $protected=Join-Path $signingRoot 'password.dpapi'
 if(!(Test-Path $key) -or !(Test-Path $protected)){throw 'Original Hearth signing key is unavailable. Restore its secure backup; do not generate a replacement.'}
 $secure=(Get-Content $protected -Raw).Trim() | ConvertTo-SecureString
 $pointer=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
 try {
  $env:HEARTH_SIGNING_PASSWORD=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
  $env:HEARTH_SIGNING_KEY=$key
  & $Action
 } finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
  Remove-Item Env:HEARTH_SIGNING_PASSWORD -ErrorAction SilentlyContinue
  Remove-Item Env:HEARTH_SIGNING_KEY -ErrorAction SilentlyContinue
 }
}

