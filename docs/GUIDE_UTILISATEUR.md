# Landed — mode d’emploi (visite guidée)

Ce guide suit une utilisation réelle de l’application : un parrainage d’époux ou de conjoint (au Canada) pour un couple fictif. Les personnes sont fictives, tout comme le passeport « spécimen ». Chaque capture d’écran provient de l’application en fonctionnement (les captures montrent l’interface en anglais ; l’interface, les courriels et les documents sont aussi offerts en français).

**Vous voulez l’essayer gratuitement ?** Voir « Try it on your own computer » dans [SETUP.md](SETUP.md) (en anglais). Vous n’avez besoin ni de serveur, ni de nom de domaine, ni de compte de courriel, ni de clé d’API pour cela.

> **English version:** [USER_GUIDE.md](USER_GUIDE.md).

---

## 1. Créer le compte de votre cabinet

Le propriétaire du cabinet s’inscrit avec le nom du cabinet, son nom, son adresse courriel et un mot de passe (12 caractères ou plus). Les membres du personnel sont invités plus tard à partir de **Équipe**.

![Écran d’inscription](img/01-signup.jpg)

## 2. Profil de professionnel et signature (une seule fois)

Indiquez la catégorie et le numéro de votre permis, l’adresse et le téléphone de votre entreprise, puis tracez votre signature. Landed les réutilise sur chaque formulaire Recours aux services d’un représentant (IMM 5476) et chaque entente de services. L’enregistrement ou la modification de la signature vous envoie un avis de sécurité par courriel.

![Profil et signature](img/02-profile.jpg)

## 3. Choisir la demande

Cherchez parmi les 27 types de demande ou filtrez par catégorie et selon que le demandeur est au Canada ou à l’extérieur du Canada. Chaque fiche énumère les formulaires d’IRCC en cause. **Ouvrir un dossier exemple** charge un exemple tout prêt pour explorer sans risque.

![Écran d’accueil](img/03-home.jpg)

## 4. Collecte : personnes, documents, renseignements

Chaque personne visée par la demande a son onglet (répondant, demandeur principal, membres de la famille). Téléversez les photos des passeports, des tampons et des certificats ; si une clé d’API Claude ou une clé OpenRouter est configurée, Landed les lit et remplit les champs.

- **Contour rose + étiquette « IA »** = valeur lue par l’IA, pas encore vérifiée par une personne. Rien ne peut être signé ni exporté tant que tous les champs roses ne sont pas vérifiés.
- La zone de lecture automatique du passeport (les deux lignes de `<<<` au bas de la page) est contrôlée au moyen de ses chiffres de contrôle intégrés : un numéro de passeport ou une date de naissance mal lus sont donc repérés.
- Les valeurs que vous tapez vous-même sont considérées comme vérifiées.

![Collecte pour le répondant](img/04-intake-sponsor.jpg)
![Collecte pour la demandeuse, avec un passeport téléversé](img/05-intake-applicant.jpg)

## 5. Formulaires

Landed détermine les formulaires dont chaque personne a besoin et indique ce qui manque encore pour chacun. Il indique aussi comment chaque formulaire est signé (PDF imprimé et signé, portail d’IRCC ou en ligne).

![Étape Formulaires](img/06-forms.jpg)

## 6. Entente de services

L’entente de services (mandat) est produite à partir du dossier : services, honoraires, calendrier de paiement, débours et langue du client. Elle est signée en même temps que les formulaires. Si la langue du client est le français, l’entente et les documents à signer sont rédigés en français.

![Étape Entente](img/07-agreement.jpg)

## 7. Vérification : rien ne part avant d’être vérifié

La vérification énumère tout ce qui bloque le dossier : valeurs de l’IA non vérifiées, renseignements manquants, signatures manquantes. Vous cochez la case qui confirme que vous avez examiné le dossier et que vous en assumez la responsabilité professionnelle.

![Vérification avant que tout soit vérifié](img/08-review-not-ready.jpg)

## 8. Envoyer pour signature

En un clic, chaque adulte reçoit par courriel un lien de signature personnel dans sa langue (9 langues). Sur cet ordinateur de démonstration, le courriel n’est pas configuré : les liens s’affichent donc à l’écran.

![Liens de signature envoyés](img/09-signatures-sent.jpg)

## 9. Le client signe sur son téléphone

Aucune application ni aucun compte ne sont nécessaires. Le client lit chaque document, tape son nom, trace sa signature du doigt et donne son accord. Il reçoit immédiatement le PDF signé par courriel.

| Documents | Signature | Terminé |
|---|---|---|
| ![Vue des documents par le client](img/10-client-phone-top.jpg) | ![Signature par le client](img/11-client-phone-sign.jpg) | ![Signature terminée](img/12-client-phone-done.jpg) |

Le PDF signé contient chaque document et la signature, et se termine par un **certificat de signature** : qui a signé, quand, à partir de quelle adresse IP et de quel appareil, ainsi qu’une empreinte (hachage) du contenu exact qui a été signé.

| Page 1 | Page 2 | Certificat |
|---|---|---|
| ![PDF signé, page 1](img/17-signed-pdf-1.jpg) | ![PDF signé, page 2](img/17-signed-pdf-2.jpg) | ![Certificat de signature](img/17-signed-pdf-3.jpg) |

Si vous modifiez quoi que ce soit dans un document après la signature du client, Landed indique que cette signature est **périmée** et vous demande d’envoyer un nouveau lien. Ainsi, un client n’est jamais lié par un texte qu’il n’a pas vu. Le fait de changer la langue de votre propre écran ne rend pas une signature périmée : les documents d’un client sont toujours produits dans la langue dans laquelle ils lui ont été envoyés.

## 10. Le représentant signe, le dossier est prêt

Une fois que les clients ont signé, vous signez à titre de représentant en un clic (avec votre signature enregistrée).

![Toutes les signatures recueillies](img/13-signatures-done.jpg)
![Prêt à exporter](img/14-review-ready.jpg)

## 11. Exporter la trousse

Un seul fichier ZIP contient tout, par personne :

```
DANIEL MORRISON/forms/IMM 1344.pdf, IMM 5532.pdf, IMM 5476.pdf, Service agreement.pdf
DANIEL MORRISON/signed - DANIEL MORRISON.pdf
SELIN AYDIN/forms/IMM 5532.pdf, IMM 0008.pdf, IMM 5669.pdf, IMM 5406.pdf, IMM 5562.pdf, IMM 5476.pdf
SELIN AYDIN/signed - SELIN AYDIN.pdf
SELIN AYDIN/travel-history.csv
SELIN AYDIN/documents/Passport bio page - specimen-passport.jpg
INDEX.txt          (contenu de la trousse + liste de contrôle des pièces justificatives)
audit-trail.pdf    (chaque action effectuée sur le dossier, avec l’heure et l’adresse IP)
data.json          (toutes les valeurs, à copier dans le portail d’IRCC)
```

Chaque fichier `forms/*.pdf` est une fiche de saisie : les valeurs exactes pour ce formulaire d’IRCC, champ par champ. Copiez-les dans le formulaire officiel d’IRCC ou dans le portail d’IRCC. Les fiches, l’index et la piste d’audit sont produits dans la langue de votre écran ; les noms des dossiers et des fichiers du ZIP restent en anglais. Pour remplir directement le PDF officiel, voir « Formulaires officiels d’IRCC » ci-dessous.

## 12. Page Sécurité

Chaque compte a une page Sécurité qui permet de changer le mot de passe, d’activer la vérification en deux étapes (application d’authentification) et de consulter la liste des **alertes de sécurité**. Landed les envoie immédiatement par courriel, dans la langue choisie par chaque utilisateur. Le propriétaire voit les alertes de tout le cabinet.

![Page Sécurité](img/15-security.jpg)

Ce qui déclenche un courriel d’alerte :

| Événement | Qui reçoit le courriel |
|---|---|
| Connexion à partir d’un nouvel appareil ou d’un nouveau lieu | la personne + le propriétaire du cabinet |
| Compte verrouillé après 8 mots de passe erronés | la personne + le propriétaire du cabinet + ALERT_EMAIL |
| Mot de passe correct, mais 5 codes de vérification en deux étapes erronés | la personne + le propriétaire du cabinet + ALERT_EMAIL |
| Mot de passe changé ou réinitialisé | la personne + le propriétaire du cabinet |
| Signature de représentant modifiée | la personne + le propriétaire du cabinet |
| Vérification en deux étapes désactivée | la personne + le propriétaire du cabinet + ALERT_EMAIL |
| Nombre inhabituel de documents ou de trousses téléchargés en une heure | la personne + le propriétaire du cabinet + ALERT_EMAIL |
| Historique d’audit modifié directement dans la base de données (vérifié chaque jour) | le propriétaire du cabinet + ALERT_EMAIL (urgent) |

La **surveillance des pages d’IRCC** (propriétaire seulement) indique les pages officielles d’IRCC que Landed vérifie chaque jour. Lorsque l’une d’elles change, ALERT_EMAIL reçoit un courriel afin que la liste des formulaires puisse être vérifiée.

## 13. Téléphones, tablettes et « Ajouter à l’écran d’accueil »

Landed fonctionne dans tout navigateur récent. Sur un téléphone ou une tablette, vous pouvez l’installer comme une application :

- **iPhone/iPad (Safari) :** bouton Partager → **Sur l’écran d’accueil**.
- **Android (Chrome) :** touchez **Installer** dans la bannière, ou menu ⋮ → **Installer l’application**.
- **Ordinateur (Chrome/Edge) :** l’icône d’installation dans la barre d’adresse.

L’application s’ouvre alors en plein écran à partir de sa propre icône. Les données des clients ne sont jamais stockées sur l’appareil ; elles proviennent toujours du serveur.

![Landed sur un téléphone](img/16-phone-app.jpg)

---

## Ce qui nécessite des services payants

| Fonctionnalité | Fonctionne sans rien payer ? | Nécessite |
|---|---|---|
| Tout ce que décrit ce guide, sauf la lecture automatique des documents | ✅ oui, sur votre propre ordinateur | — |
| Lecture automatique des passeports et des documents | ❌ | Clé d’API Claude ou clé OpenRouter (crédit prépayé ; quelques cents par document) |
| Vrais courriels aux clients | ❌ (les liens s’affichent plutôt à l’écran) | Service de courriel comme Postmark |
| Utilisation de partout, par de vrais clients | ❌ | Serveur au Canada + nom de domaine |

## Formulaires officiels d’IRCC (remplir le vrai PDF)

À l’étape **Formulaires**, chaque formulaire PDF d’IRCC a une zone **Formulaire officiel d’IRCC**.

1. **Obtenez-le une seule fois.** Cliquez sur **Obtenir le IMM 5257 auprès d’IRCC**. Landed télécharge le formulaire vierge actuel à partir de canada.ca et le conserve dans la bibliothèque de formulaires de votre cabinet.
2. **Si IRCC bloque le téléchargement**, Landed affiche les étapes à suivre : ouvrez la page d’IRCC consacrée au formulaire, téléchargez le PDF et choisissez le fichier dans Landed. Ne l’ouvrez pas et ne le réenregistrez pas d’abord dans Aperçu, car cela endommage le formulaire d’IRCC. Landed vérifie qu’il s’agit du bon formulaire et d’un fichier original d’IRCC.
3. **Téléchargez-le rempli.** Pour les formulaires que Landed peut remplir, cliquez sur **Télécharger le IMM 5257 rempli**. Landed inscrit les réponses du client dans le formulaire même d’IRCC. Le verrou d’IRCC permet de remplir le formulaire : rien n’est contourné.
4. **Terminez dans Adobe Acrobat Reader** (gratuit ; Aperçu sur Mac ne peut pas ouvrir les formulaires d’IRCC). Vérifiez chaque page par rapport aux documents, remplissez les sections que Landed énumère (en français si votre écran est en français), puis appuyez sur le bouton **Valider** d’IRCC pour créer la page de codes à barres.

Tous les dossiers clients du cabinet utilisent l’exemplaire de la bibliothèque. Utilisez **Vérifier s’il existe une version plus récente** lorsqu’IRCC met à jour un formulaire, car IRCC refuse les versions périmées.
