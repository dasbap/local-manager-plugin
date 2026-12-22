# Local Manager Plugin

Plugin local pour ChatGPT Desktop. Il fournit un serveur MCP Node.js qui exécute des commandes PowerShell sur la machine Windows où le plugin est installé.

## Dossiers de travail

- `C:\\save\\perso\\mhfzz-overlay`
- `C:\\Program Files\\Rain Frontier`

Les commandes PowerShell sont libres. Le dossier sélectionné est le répertoire de départ ; un script peut ensuite utiliser les chemins absolus accessibles au compte Windows.

## Outils MCP

- `get_environment` : vérifie les chemins, l'utilisateur, l'élévation, PowerShell et Node.
- `list_processes` : liste les processus Rain Frontier et Monster Hunter Frontier.
- `run_powershell` : exécute un script PowerShell arbitraire.

Pour une commande élevée, l'appel doit utiliser `require_admin=true`. Le serveur déclenche alors la boîte UAC Windows. L'utilisateur doit également confirmer l'opération dans la conversation avant l'appel. UAC ne peut pas être contourné par le plugin. Le délai `timeout_seconds` s'applique à l'exécution élevée après validation UAC ; le temps passé à attendre la réponse UAC n'est pas comptabilisé. Les sorties sont limitées à 2 Mio par flux.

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

## ZIP automatisé

Chaque push sur `main` et chaque lancement manuel du workflow GitHub Actions construit le bundle et publie un artifact ZIP téléchargeable. Le ZIP contient le manifeste, la configuration MCP, le serveur compilé et le skill. Node.js reste requis sur la machine hôte.

## Installation locale

Décompresser l'archive, puis ajouter le dossier comme plugin local dans ChatGPT Desktop. La configuration MCP lance `node ${PLUGIN_ROOT}/dist/index.js`.
