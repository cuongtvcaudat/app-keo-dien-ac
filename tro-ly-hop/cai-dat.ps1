# Cai dat Tro ly hop tren Windows. Chay lai lenh nay de cap nhat; du lieu cu duoc giu nguyen.
# Khong can quyen quan tri. Khong dau de moi may Windows hien dung chu.
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  $nhanh = if ($env:TLH_NHANH) { $env:TLH_NHANH } else { 'claude/keen-cray-vyo84d' }
  $dich = Join-Path $env:LOCALAPPDATA 'TroLyHop'
  $tam = Join-Path ([IO.Path]::GetTempPath()) ('tlh-' + [guid]::NewGuid().ToString('N'))
  function Buoc($s) { Write-Host "`n== $s" -ForegroundColor Cyan }
  function Canh($s) { Write-Host $s -ForegroundColor Yellow }

  try {
    New-Item -ItemType Directory -Force $dich, $tam | Out-Null

    Buoc '1/5 Tai Tro ly hop'
    $kho = 'https://github.com/cuongtvcaudat/app-keo-dien-ac/archive/refs/heads'
    try { Invoke-WebRequest -UseBasicParsing "$kho/$nhanh.zip" -OutFile "$tam\app.zip" }
    catch { Invoke-WebRequest -UseBasicParsing "$kho/main.zip" -OutFile "$tam\app.zip" } # nhanh da gop vao main
    Expand-Archive "$tam\app.zip" "$tam\app"
    $nguon = Get-ChildItem "$tam\app" -Directory | Select-Object -First 1
    Copy-Item (Join-Path $nguon.FullName 'tro-ly-hop\*') $dich -Recurse -Force

    Buoc '2/5 Kiem tra Node.js'
    $nodeRieng = Join-Path $dich 'node'
    $coNode = $false
    if (Test-Path "$nodeRieng\node.exe") { $coNode = $true; $env:Path = "$nodeRieng;$env:Path" }
    elseif (Get-Command node -ErrorAction SilentlyContinue) {
      $coNode = [version]((& node -v).TrimStart('v')) -ge [version]'22.9.0'
    }
    if (-not $coNode) {
      Write-Host 'Dang tai Node.js (ban rieng cho app, khong anh huong may)...'
      $goc = 'https://nodejs.org/dist/latest-v24.x'
      $tong = (Invoke-WebRequest -UseBasicParsing "$goc/SHASUMS256.txt").Content
      if ($tong -is [byte[]]) { $tong = [Text.Encoding]::ASCII.GetString($tong) }
      if ($tong -notmatch '([0-9a-f]{64})\s+(node-v[\d.]+-win-x64\.zip)') { throw 'Khong doc duoc danh sach ban Node.js' }
      $ma = $Matches[1]; $ten = $Matches[2]
      Invoke-WebRequest -UseBasicParsing "$goc/$ten" -OutFile "$tam\node.zip"
      if ((Get-FileHash "$tam\node.zip" -Algorithm SHA256).Hash -ne $ma) { throw 'File Node.js tai ve bi hong, chay lai lenh cai' }
      Expand-Archive "$tam\node.zip" "$tam\node"
      Move-Item (Get-ChildItem "$tam\node" -Directory | Select-Object -First 1).FullName $nodeRieng
      $env:Path = "$nodeRieng;$env:Path"
    }
    Write-Host "Node.js $(& node -v)"

    Buoc '3/5 Cai thu vien'
    Push-Location $dich
    try { & npm.cmd install --omit=dev --no-audit --no-fund --loglevel=error; if ($LASTEXITCODE) { throw 'Cai thu vien khong duoc. Kiem tra mang roi chay lai' } }
    finally { Pop-Location }

    Buoc '4/5 Kiem tra Claude Code'
    $claudeRieng = Join-Path $env:USERPROFILE '.local\bin\claude.exe'
    if (-not (Test-Path $claudeRieng) -and -not (Get-Command claude -ErrorAction SilentlyContinue)) {
      & powershell.exe -NoProfile -ExecutionPolicy Bypass -Command 'irm https://claude.ai/install.ps1 | iex'
    }
    $claude = if (Test-Path $claudeRieng) { $claudeRieng } else { (Get-Command claude.cmd, claude.exe -ErrorAction SilentlyContinue | Select-Object -First 1).Source }
    if (-not $claude) { Canh 'Chua cai duoc Claude Code. App van nghe va luu loi thoai, nhung chua rut duoc ket luan.' }
    elseif (-not $env:TLH_KHONG_HOI) {
      & $claude auth status *> $null
      if ($LASTEXITCODE) {
        Canh 'Trinh duyet se mo ra: dang nhap tai khoan Claude cua anh.'
        & $claude auth login
      }
    }

    Buoc '5/5 Kiem tra Chrome va tao bieu tuong'
    $chrome = "$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe", "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe" | Where-Object { Test-Path $_ } | Select-Object -First 1
    if (-not $chrome) {
      Canh 'May chua co Google Chrome. Cai Chrome xong roi mo bieu tuong "Tro ly hop".'
      if (-not $env:TLH_KHONG_HOI) { Start-Process 'https://www.google.com/chrome/' }
    } elseif ([version](Get-Item $chrome).VersionInfo.ProductVersion -lt [version]'135.0') { Canh 'Chrome da cu. Mo menu Tro giup > Gioi thieu ve Chrome de cap nhat.' }
    $lk = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Tro ly hop.lnk'))
    $lk.TargetPath = Join-Path $dich 'chay.bat'; $lk.WorkingDirectory = $dich; $lk.Save()

    Write-Host "`nXONG. Bieu tuong 'Tro ly hop' da co tren man hinh chinh." -ForegroundColor Green
    if (-not $env:TLH_KHONG_HOI) { Start-Process (Join-Path $dich 'chay.bat') -WorkingDirectory $dich }
  } catch {
    Write-Host "`nLOI: $($_.Exception.Message)" -ForegroundColor Red
    Write-Host 'Chup man hinh nay gui lai cho Claude de sua.' -ForegroundColor Red
    if ($env:TLH_KHONG_HOI) { throw }
  } finally { Remove-Item $tam -Recurse -Force -ErrorAction SilentlyContinue }
}
