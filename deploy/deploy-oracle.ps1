# Publica o Damas Brasil numa VM Ubuntu/Debian (Oracle Cloud Always Free) a partir do Windows.
# Uso (na pasta do projeto):
#   powershell -ExecutionPolicy Bypass -File deploy\deploy-oracle.ps1 -Ip 1.2.3.4
#   powershell -ExecutionPolicy Bypass -File deploy\deploy-oracle.ps1 -Ip 1.2.3.4 -Domain damas.seudominio.com
#   powershell -ExecutionPolicy Bypass -File deploy\deploy-oracle.ps1 -Ip 1.2.3.4 -Key "$env:USERPROFILE\.ssh\damas_oracle" -User ubuntu
param(
  [Parameter(Mandatory = $true)][string]$Ip,
  [string]$Domain = '',
  [string]$User = 'ubuntu',
  [string]$Key = "$env:USERPROFILE\.ssh\damas_oracle"
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$tar = Join-Path $env:TEMP 'damas-brasil-site.tar.gz'

Write-Host "==> Empacotando o site (somente arquivos versionados)" -ForegroundColor Cyan
git -C $root archive --format=tar.gz -o $tar HEAD
if ($LASTEXITCODE -ne 0) { throw "git archive falhou" }

Write-Host "==> Enviando para $User@$Ip" -ForegroundColor Cyan
scp -i $Key -o StrictHostKeyChecking=accept-new $tar "${User}@${Ip}:/tmp/damas-brasil-site.tar.gz"
if ($LASTEXITCODE -ne 0) { throw "scp falhou (confira IP, porta 22 na Security List e a chave SSH)" }

$install = if ($Domain) { "sudo bash /tmp/damas-brasil-site/deploy/install-ubuntu.sh '$Domain'" } else { "sudo bash /tmp/damas-brasil-site/deploy/install-ubuntu.sh" }
$remote = "rm -rf /tmp/damas-brasil-site && mkdir -p /tmp/damas-brasil-site && tar -xzf /tmp/damas-brasil-site.tar.gz -C /tmp/damas-brasil-site && $install"

Write-Host "==> Instalando na VM (Node, systemd, Caddy e firewall)" -ForegroundColor Cyan
ssh -i $Key -o StrictHostKeyChecking=accept-new "${User}@${Ip}" $remote
if ($LASTEXITCODE -ne 0) { throw "instalação remota falhou" }

Remove-Item -Force $tar -ErrorAction SilentlyContinue
Write-Host "==> Concluído." -ForegroundColor Green
