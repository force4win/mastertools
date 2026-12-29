# Ejecutar en PowerShell COMO ADMINISTRADOR para abrir el puerto en la red local.
# Uso:  powershell -ExecutionPolicy Bypass -File scripts\allow-lan-firewall.ps1

$port = if ($env:PORT) { [int]$env:PORT } else { 3000 }
$name = "PocketTools TCP $port"

$existing = Get-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue
if ($existing) {
    Write-Host "La regla '$name' ya existe." -ForegroundColor Yellow
    $existing | Select-Object DisplayName, Enabled, Direction, Action
    exit 0
}

New-NetFirewallRule -DisplayName $name `
    -Direction Inbound `
    -Action Allow `
    -Protocol TCP `
    -LocalPort $port `
    -Profile Private,Domain `
    -Description "Permite acceso LAN a PocketTools (celular en la misma Wi-Fi)"

Write-Host "Regla creada. Ahora en el celular abre:" -ForegroundColor Green
Write-Host "  http://<IP-de-esta-PC>:$port"
Get-NetIPAddress -AddressFamily IPv4 |
    Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254*' } |
    ForEach-Object { Write-Host "  http://$($_.IPAddress):$port  ($($_.InterfaceAlias))" }
