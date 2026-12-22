---
name: local-manager-workflow
description: Utiliser le serveur local pour inspecter et contrôler PowerShell, le dépôt mhfzz-overlay et Rain Frontier sur Windows.
---

# Local Manager

- Commencer par appeler `get_environment` pour vérifier que les deux chemins sont accessibles.
- Utiliser `list_processes` pour repérer Rain Frontier et `client.exe`.
- Exécuter les commandes avec `run_powershell` en choisissant le répertoire de départ adapté :
  - `C:\\save\\perso\\mhfzz-overlay`
  - `C:\\Program Files\\Rain Frontier`
- Le script PowerShell est libre : les commandes peuvent lire, écrire, compiler, lancer des programmes et gérer les processus selon les permissions du compte Windows.
- Avant toute commande nécessitant l'élévation, expliquer l'opération et demander une confirmation explicite à l'utilisateur. Après confirmation, appeler l'outil avec `require_admin=true`. Windows affiche alors sa boîte UAC. Ne jamais contourner UAC.
- Ne pas demander une élévation pour une commande qui fonctionne sans.
- Ne jamais déclarer une opération réussie sans vérifier son code de sortie et son résultat.
- Pour une action destructive ou susceptible de fermer le jeu, arrêter un processus ou supprimer des données, demander une confirmation distincte décrivant précisément l'action.
