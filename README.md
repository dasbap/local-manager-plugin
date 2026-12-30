# Local Manager Plugin

Plugin local pour ChatGPT Desktop. Il fournit un serveur MCP Node.js qui exécute des commandes PowerShell sur la machine Windows où le plugin est installé.

## Exécution PowerShell

Les commandes et scripts PowerShell sont exécutés sans liste blanche ni liste noire. Le répertoire de travail peut être n’importe quel dossier accessible au compte Windows, y compris les chemins absolus, lecteurs réseau et chemins UNC. Les permissions NTFS et les contrôles Windows restent applicables. Les opérations nécessitant des droits administrateur passent par UAC avec `require_admin=true`.


## Outils MCP

- `get_environment` : vérifie les chemins, l'utilisateur, l'élévation, PowerShell et Node.
- `list_processes` : liste les processus Rain Frontier et Monster Hunter Frontier.
- `run_powershell` : exécute un script PowerShell arbitraire.

Pour une commande élevée, l'appel doit utiliser `require_admin=true`. Le serveur déclenche alors la boîte UAC Windows. L'utilisateur doit approuver cette demande dans Windows. Le plugin ne contourne pas UAC et ne fournit pas de mécanisme autonome garantissant une confirmation dans l'interface conversationnelle : cette confirmation relève du client et du fonctionnement de l'assistant. Le timeout `timeout_seconds` s'applique à l'exécution élevée après validation UAC ; le temps passé à attendre la réponse UAC n'est pas comptabilisé.



Les codes de sortie des exécutables natifs sont repris depuis `$LASTEXITCODE` lorsqu'il est disponible. Si PowerShell signale un échec sans fournir de code numérique, le serveur retourne `1` au lieu de déclarer la commande réussie. Pour imposer un code précis à un script complexe, terminer le script par `exit <code>`.

Les sorties stdout et stderr sont chacune limitées à 2 Mio pendant leur collecte, y compris en mode élevé. Les données excédentaires sont drainées puis ignorées pour éviter de bloquer le processus enfant. `output_truncated` indique qu'une sortie a été tronquée. En cas de timeout, le serveur tente de terminer l'arbre de processus avec `taskkill.exe` avant de forcer l'arrêt du processus principal.

## Prérequis

- Windows 10/11
- Node.js 20 ou plus récent
- npm

## Développement

```powershell
npm install
npm run build
node dist/index.js
```

Le serveur utilise le transport MCP stdio. Ne pas écrire de logs sur stdout.

## Tests Windows

Le workflow GitHub Actions exécute des tests d'intégration sur `windows-latest` : répertoire contenant des espaces, code de sortie natif, erreur PowerShell, timeout et limitation des sorties. Les tests ne déclenchent pas UAC et ne remplacent pas un essai d'élévation sur une machine Windows interactive.

Lancer les tests localement :

```powershell
npm install
npm run build
New-Item -ItemType Directory -Force 'C:\Program Files\Rain Frontier'
node --test tests/windows.integration.test.js
```

## ZIP automatisé

Chaque push sur `main` et chaque lancement manuel du workflow GitHub Actions construit le bundle et publie un artifact ZIP téléchargeable. Le ZIP contient le manifeste, la configuration MCP, le serveur compilé et le skill. Node.js reste requis sur la machine hôte.

## Installation locale

Décompresser l'archive, puis ajouter le dossier comme plugin local dans ChatGPT Desktop. La configuration MCP lance `node ${PLUGIN_ROOT}/dist/index.js`.


## Connexion à ChatGPT via OpenAI Secure MCP Tunnel

Le serveur MCP local peut être exposé à ChatGPT sans ouvrir de port entrant grâce au client officiel OpenAI `tunnel-client`. Le serveur conserve son transport STDIO : `tunnel-client` le lance comme processus enfant.

Voir [docs/secure-mcp-tunnel.md](docs/secure-mcp-tunnel.md) pour les prérequis, la configuration du profil, le démarrage et l'installation du connecteur ChatGPT.

Depuis PowerShell, après avoir installé `tunnel-client` et construit le plugin :

```powershell
$env:CONTROL_PLANE_API_KEY = Read-Host "OpenAI tunnel runtime API key"
.\scripts\setup-secure-mcp-tunnel.ps1 -TunnelId "tunnel_..."
.\scripts\run-secure-mcp-tunnel.ps1
```

Le processus `run-secure-mcp-tunnel.ps1` doit rester actif pendant l'utilisation du connecteur. La clé runtime est fournie via l'environnement et n'est pas enregistrée dans le dépôt. Le serveur `run_powershell` permet l'exécution de scripts PowerShell arbitraires avec les permissions du compte Windows : n'installez ce connecteur que si cet accès est voulu.
