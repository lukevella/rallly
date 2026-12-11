# Quota, expiration et liste d’attente

Un participant disposant déjà d’une réponse peut rejoindre ou quitter explicitement la liste d’un créneau complet. Un invité sans réponse enregistre d’abord son nom et une réponse (par exemple « Non » au créneau complet). Une entrée en attente ne compte pas comme un « Oui ». Les inscriptions sont uniques par participant et créneau, et l’ordre de promotion suit l’ordre d’arrivée.

Lorsqu’un « Oui » est retiré ou qu’un participant confirmé est supprimé, la première personne en attente obtient un « Oui » si le sondage accepte encore les votes. Une augmentation du quota attribue les nouvelles places dans cet ordre ; supprimer le quota attribue une place à toutes les personnes en attente, tant que le sondage est ouvert et non expiré. Les sondages sans quota continuent d’accepter les votes sans limite. Aucune inscription ni promotion n’est effectuée après clôture ou expiration ; une inscription existante peut alors rester visible. Aucun courriel n’est envoyé.

Les données sont actualisées après une action dans le navigateur courant. Les autres navigateurs doivent recharger leur page pour voir les changements. Les règles existantes de visibilité des résultats et d’autorisation continuent de s’appliquer.

La réduction du quota sous le nombre de « Oui » existants reste un défaut connu, dont la correction doit être intégrée séparément.

## Migration

Appliquer les migrations en attente, notamment `20261210120000_poll_slot_cap` et `20261211120000_add_slot_waitlist`, sur la base destinée à cette version. Le projet utilise `pnpm db:deploy` à la racine (`prisma migrate deploy`) ; le script de démarrage Docker applique également les migrations avant de lancer le serveur, sauf en mode maintenance. Configurer au préalable les variables de connexion de l’environnement cible, sans les commiter. Ne pas utiliser `db:reset` sur une base contenant des données à conserver.

## Démonstration manuelle à effectuer

1. Créer un sondage ouvert avec une échéance future et un quota de 1. Ouvrir son lien dans trois sessions de navigateur distinctes.
2. Alice répond « Oui ». Bob puis Carine enregistrent chacun une réponse « Non », puis rejoignent la liste dans cet ordre et vérifient l’état « En attente ».
3. Alice remplace son « Oui » par « Non » et enregistre. Après rechargement dans les deux autres sessions, Bob doit avoir « Oui » sans être en attente ; Carine reste en attente.

## Vérifications

Les tests automatisés d’intégration utilisent PostgreSQL réel et des données synthétiques : quota et votes concurrents, unicité et retrait, FIFO, promotion après désistement ou suppression, concurrence entre promotion et vote, expiration après attente d’un verrou, clôture, augmentation et suppression du quota, votes sans quota. Les tests navigateur automatisés couvrent le parcours Alice–Bob–Carine et la création préalable d’une réponse invité. La recette manuelle du groupe reste à effectuer.

Le refus des écritures après l’échéance est contrôlé côté serveur. Le déclenchement périodique du traitement de fermeture automatique n’a pas été vérifié par ces tests.
