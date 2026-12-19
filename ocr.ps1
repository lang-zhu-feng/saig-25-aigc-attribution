param([string]$Path)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null=[Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
$null=[Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]
$null=[Windows.Storage.Streams.IRandomAccessStreamWithContentType,Windows.Storage.Streams,ContentType=WindowsRuntime]
$null=[Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
$null=[Windows.Graphics.Imaging.SoftwareBitmap,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
$task=[System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {$_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Length -eq 1 -and $_.GetGenericArguments().Length -eq 1} | Select-Object -First 1
function Receive-Result($Op,$Type) {
  $waiter=$task.MakeGenericMethod($Type).Invoke($null,@($Op))
  $waiter.GetAwaiter().GetResult()
}
$engine=[Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
$result=@()
foreach($part in (Get-ChildItem -LiteralPath $Path -Filter '*.png')){
 $f=Receive-Result ([Windows.Storage.StorageFile]::GetFileFromPathAsync($part.FullName)) ([Windows.Storage.StorageFile])
 $stream=Receive-Result ($f.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
 $dec=Receive-Result ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
 $bmp=Receive-Result ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
 $ocr=Receive-Result ($engine.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
 foreach($line in $ocr.Lines){
   $words=@()
   foreach($word in $line.Words){$r=$word.BoundingRect;$words+=,@($word.Text,$r.X,$r.Y,$r.Width,$r.Height)}
   $result+=@{part=$part.BaseName;words=$words}
 }
 $bmp.Dispose()
 $stream.Dispose()
}
ConvertTo-Json -InputObject $result -Depth 6 -Compress
