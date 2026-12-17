# TokenZswap • Du clic dans React à la transaction Ethereum

**Cours pratique de développement full stack Web3 · Niveau débutant à soutenance 42**

Imagine que tu présentes ton écran. Tu saisis **100 SF2** et le site annonce environ **96,068139 TKB**. Le correcteur te pose trois questions. Qui a calculé ce nombre ? Pourquoi MetaMask s’ouvre-t-il deux fois ? Si je change le texte de la page pour afficher 1 000 TKB, combien vais-je recevoir ?

À la fin du cours, tu sauras répondre en ouvrant les bons fichiers, refaire le calcul et montrer où chaque règle est appliquée. Garde un terminal à la racine du dépôt et un éditeur ouvert. Avant chaque expérience, écris ce que tu penses observer. Si le résultat te surprend, cherche la première étape où ta prédiction diverge.

## Comment utiliser le livre blanc

Le [livre blanc en anglais](documentation/whitepaper.md) présente le fonctionnement économique de TokenZswap au correcteur. Après les chapitres 7 à 10, reprends son exemple chiffré en cachant la dernière ligne du tableau. Bob possède 100 parts sur 1 100. Calcule son retrait après le swap, puis explique pourquoi la vente du NFT à 25 TKB ne change aucun des deux montants. Vérifie ton calcul avec les réserves exactes avant de tronquer les décimales pour l’affichage.

## Parcours conseillé

| Séance | Chapitres | Ce que tu sauras faire |
| --- | --- | --- |
| 1 · Prendre en main | [1](#c1) · [2](#c2) · [3](#c3) | Lancer le bon réseau, dessiner l’architecture et lire une transaction |
| 2 · Programmer les actifs | [4](#c4) · [5](#c5) · [6](#c6) | Lire Solidity, expliquer les permissions et distribuer les jetons |
| 3 · Comprendre la finance du projet | [7](#c7) · [8](#c8) · [9](#c9) | Calculer un swap, émettre des parts et les retirer |
| 4 · Vendre un NFT | [10](#c10) · [11](#c11) | Suivre la propriété du NFT et raisonner sur les échecs |
| 5 · Construire l’interface | [12](#c12) · [13](#c13) · [14](#c14) | Suivre le rendu React, le portefeuille et les appels ethers |
| 6 · Exploiter le projet | [15](#c15) · [16](#c16) · [17](#c17) | Lire la chaîne, expliquer Docker, tester et diagnostiquer |
| 7 · Soutenance blanche | [18](#c18) · [19](#c19) · [20](#c20) | Réaliser les travaux pratiques, répondre aux questions et réviser |
| 8 · Bonus de marché | [21](#c21) · [22](#c22) · [23](#c23) | Refaire le calcul de l’impact, décoder les événements et tracer les réserves |

Les captures viennent du dépôt et montrent Anvil. Les valeurs des exercices sont volontairement fixées. Sur Sepolia, d’autres utilisateurs peuvent modifier la pool et acheter les NFT entre deux lectures.

<a id="c1"></a>
## 1. Démarrer sans confondre les environnements

### Première manipulation

Depuis le dossier qui contient le [Makefile](Makefile), lance l’échange de démonstration.

```bash
make demo
```

Ouvre [le site local](http://127.0.0.1:8080) puis [sa configuration](http://127.0.0.1:8080/deployment.json). Compare le nom du réseau sur la page, le champ `chainId` du fichier et le réseau sélectionné dans MetaMask. Utilise un compte de test dédié. Pour ce premier tour, tu peux simplement observer l’écran sans signer.

| Question | Démonstration | Laboratoire |
| --- | --- | --- |
| Commande | `make demo` | `make up` |
| Chaîne | Ethereum Sepolia, 11155111 | Anvil, 31337 |
| Contrats | Adresses existantes | Déploiement local créé ou réutilisé |
| Gas | ETH de test Sepolia à prévoir | ETH de développement disponible localement |
| Prérequis principaux | Make, Python 3.10+, Docker avec Compose | Les mêmes, avec Foundry sur le poste |
| Effet d’une transaction | Visible sur le réseau public | Limité à la chaîne locale |

**Pourquoi localhost peut-il afficher Sepolia ?** L’adresse dans la barre du navigateur indique où télécharger la page. Le réseau où l’opération sera exécutée dépend du portefeuille et des contrats configurés. Ton ordinateur peut servir la page et interroger un réseau distant.

Les deux modes utilisent le même service web. Recharge la page après une bascule. Si le port est occupé, utilise `make demo FRONTEND_PORT=18080` et ouvre le port correspondant. `make down` arrête les services du projet, y compris Anvil s’il tourne. Considère son état comme temporaire. Arrêter Docker ne retire aucun contrat de Sepolia.

**Repère visuel.** Retrouve la zone de saisie, le sens de l’échange, les réserves et ton solde. Les réserves appartiennent à la pool. Ton solde correspond à ce que ton compte peut dépenser.

![Exemple local de l’écran Swap et des réserves](documentation/screenshots/swap.png)

<a id="c2"></a>
## 2. Dessiner l’application de mémoire

Une application full stack relie une interface, des règles métier et un état persistant. Dans TokenZswap, React gère la présentation, Solidity porte les règles qui s’imposent à tous et les contrats conservent leur état sur la blockchain. Nginx distribue des fichiers. Les scripts Python préparent ou contrôlent le déploiement.

```mermaid
flowchart TD
    N[Nginx] -->|HTML, JavaScript, CSS, deployment.json| R[React]
    R --> H[useMarket]
    H --> M[market.ts et ethers]
    M --> W[Portefeuille injecté]
    W -->|JSON-RPC| P[Nœud Ethereum]
    P --> A[AMM]
    P --> T[SF2, TKB et distributeur]
    A --> L[TZLP]
    A --> T
    A --> F[Collection ERC-721]
```

Lis les flèches comme des dépendances. Le navigateur demande une lecture ou une signature au portefeuille. Le nœud donne accès à la chaîne. Les contrats peuvent s’appeler entre eux pendant l’exécution d’une seule transaction.

| Si tu cherches… | Ouvre… | Question à te poser |
| --- | --- | --- |
| Le démarrage de l’écran | [main.tsx](frontend/src/main.tsx) et [App.tsx](frontend/src/App.tsx) | Quel composant est affiché ? |
| Les formulaires | [Panels.tsx](frontend/src/Panels.tsx) | Quelle valeur est envoyée après validation ? |
| La coordination des actions | [useMarket.ts](frontend/src/useMarket.ts) | Quand relit-on les soldes ? |
| Les appels Ethereum | [market.ts](frontend/src/market.ts) | Quel contrat reçoit l’appel ? |
| Le calcul faisant autorité | [AMM.sol](code/src/AMM.sol) | Quelles écritures ont lieu ? |
| L’état initial | [DeployTokenZswap.s.sol](code/script/DeployTokenZswap.s.sol) | Qui reçoit les premières parts ? |
| Les preuves | [Tests Solidity](code/test/) et [parcours navigateur](frontend/e2e/exchange.spec.ts) | Quel comportement est réellement vérifié ? |

### Où est le backend ?

Le dépôt ne fournit pas de serveur FastAPI, de PostgreSQL, de compte personnel ni d’historique indexé. Si tu connais déjà une application CRUD, compare une requête qui met à jour deux lignes SQL avec un swap qui met à jour plusieurs contrats. Dans les deux cas, on veut éviter un paiement à moitié exécuté. Ici, une erreur propagée annule les écritures de la transaction Ethereum.

L’onglet **History** lit directement les événements du contrat par plages de blocs. Un futur service d’indexation pourrait conserver ces événements, les ranger par chaîne, transaction et position du log, puis exposer des pages filtrées. Il devrait traiter les doublons et les réorganisations de blocs. Pour un profil privé, il faudrait également prouver au serveur le contrôle de l’adresse, par exemple avec un message signé contenant un défi à usage unique. Ce sont des pistes d’architecture. Le bouton **Connect wallet** actuel demande l’accès à une adresse.

**Exercice.** Nginx s’arrête après l’envoi réussi d’un swap. Les fonds reviennent-ils automatiquement ? **Correction.** Non. Une transaction déjà diffusée peut être incluse indépendamment du navigateur. Vérifie son hash avant d’essayer à nouveau.

<a id="c3"></a>
## 3. Comprendre Ethereum avec une seule transaction

### Les objets à connaître

- Une **adresse** identifie un compte ou un contrat sur un réseau. Note toujours le couple réseau et adresse.
- Une **clé privée** permet de signer pour un compte classique. Le portefeuille la gère. Tu n’as aucune raison de la saisir dans cette application.
- Un **contrat** associe du code exécutable à un état. Chaque nœud qui vérifie un bloc doit obtenir le même résultat en exécutant les mêmes opérations.
- L’**EVM** est la machine virtuelle qui exécute ce code. Solidity est compilé en bytecode pour elle.
- Le **RPC** est l’interface par laquelle un programme interroge un nœud ou lui transmet une transaction signée.
- L’**ABI** décrit comment encoder les fonctions, décoder leurs résultats, leurs erreurs et leurs événements. L’adresse désigne la cible. L’ABI indique comment lui parler.

### Lire ou modifier

Lire `reserveA()` utilise normalement `eth_call`. Le nœud exécute une simulation et renvoie la valeur. Aucune opération payante n’est inscrite dans un bloc. Appeler `swapAForB` pour modifier la pool demande une transaction signée. Une simulation préalable peut réussir puis devenir obsolète.

Dans MetaMask, observe le destinataire, le réseau, la fonction et les montants. Pour un swap, le destinataire de l’appel est l’AMM. La quantité de SF2 est encodée dans les données de l’appel. Une valeur native de **0 ETH** est donc compatible avec un échange de **100 SF2**.

### Du clic au reçu

1. L’interface prépare les données de l’appel. Les quatre premiers octets identifient la fonction par sa signature, par exemple `swapAForB(uint256)`. Les arguments encodés suivent.
2. Le portefeuille présente la demande. Le compte possède un numéro de séquence appelé **nonce**, qui ordonne ses transactions.
3. Après signature et diffusion, un **hash** identifie la transaction. Elle peut encore attendre, être remplacée ou échouer.
4. Le bloc contient la transaction exécutée. Le **reçu** indique notamment son statut, le gas utilisé et les événements. Un statut égal à 1 indique une exécution réussie.
5. Le site relit la chaîne. Une première confirmation ne constitue pas une garantie de finalité absolue.

Le **gas** mesure le travail d’exécution. Dans le cas courant, le coût d’exécution en wei vaut `gasUsed × effectiveGasPrice`. Exemple fictif avec 80 000 unités à 2 gwei chacune, soit 160 000 gwei ou 0,00016 ETH. Les 3 % du swap sont comptés en jetons d’entrée. Ce sont deux dépenses distinctes. Un refus avant diffusion ne consomme aucun gas. Une exécution incluse qui échoue peut en consommer.

**Vérifie ta compréhension.** Un formulaire affiche « pending ». Peux-tu annoncer un succès ? Non. Tu disposes d’un identifiant à suivre. Attends le reçu et contrôle les changements de soldes.

<a id="c4"></a>
## 4. Lire Solidity sans se perdre

Ouvre [AMM.sol](code/src/AMM.sol). Commence par les variables, puis le constructeur, puis une seule fonction. Évite de lire les dépendances OpenZeppelin en entier au premier passage.

| Expression du contrat | Sens concret |
| --- | --- |
| `uint256` | Entier de 0 à 2²⁵⁶ − 1. Les montants ne portent aucune virgule. |
| `address` | Adresse Ethereum sur 20 octets |
| `IERC20 public immutable tokenA` | Référence à un jeton, fixée à la construction, lisible par une fonction générée |
| `uint256 public reserveA` | Valeur persistante qui change après les opérations de pool |
| `constant` | Valeur connue à la compilation, comme le taux de frais |
| `msg.sender` | Appelant immédiat de cette fonction |
| `address(this)` | Adresse du contrat en cours d’exécution |
| `external`, `private` | Point d’entrée externe, ou fonction réservée au code de ce contrat |
| `view`, `pure` | Lecture sans écriture, ou calcul sans lecture d’état comme `_swapOutput` |
| `require`, `revert` | Interrompent une exécution invalide et signalent son motif |
| `emit` | Écrit un événement dans les logs si la transaction aboutit |

### Construire une paire

Le constructeur vérifie que les deux adresses ont du code et qu’elles sont différentes. Il les interprète comme des interfaces ERC-20 et construit un [LPToken](code/src/LPToken.sol) en lui passant sa propre adresse. Le LP reconnaîtra ainsi l’AMM autorisé à créer et brûler des parts. Une adresse avec du code peut malgré tout exposer un comportement incompatible.

### Comprendre la mémoire avec une annonce

Une `struct Listing` regroupe vendeur, collection, numéro du NFT, prix, monnaie et état actif. Le `mapping` associe chaque numéro d’annonce à une structure. Une clé jamais écrite renvoie les valeurs par défaut, dont `active == false`.

```solidity
Listing storage listing = listings[listingId];
if (!listing.active) revert InactiveListing(listingId);
listing.active = false;
```

`storage` donne une référence à l’annonce persistante. Avec une copie en `memory`, changer le booléen de la copie ne fermerait pas l’annonce enregistrée. `calldata` désigne quant à lui des données d’entrée en lecture seule. La visibilité `private` limite les accès dans le code Solidity. Elle ne rend aucune donnée confidentielle sur une blockchain publique.

**Exercice.** Alice appelle l’AMM qui appelle SF2. Qui est `msg.sender` dans SF2 ? **Correction.** L’AMM. C’est précisément pour cela qu’Alice doit l’autoriser à prélever ses jetons.

<a id="c5"></a>
## 5. ERC-20, décimales et autorisations

Un actif fongible est interchangeable avec une autre unité du même actif. Le contrat [SocialFii42](code/src/SocialFii42.sol) vient du projet Tokenizer. Lis ses deux dictionnaires. `balances[alice]` répond à « combien possède Alice ? ». `allowances[alice][amm]` répond à « combien l’AMM peut-il encore dépenser au nom d’Alice ? ».

| Appel sur le jeton | Effet |
| --- | --- |
| `balanceOf(alice)` | Lit le solde d’Alice |
| `transfer(bob, n)` | L’appelant transfère ses propres jetons à Bob |
| `approve(amm, n)` | L’appelant fixe un plafond de dépense pour l’AMM |
| `allowance(alice, amm)` | Lit le plafond restant pour ce couple |
| `transferFrom(alice, bob, n)` | L’appelant utilise l’autorisation d’Alice pour envoyer à Bob |
| `totalSupply()` | Lit la quantité totale existante |

### Expérience sur papier

Alice possède 150 SF2 et veut en échanger 100. Le tableau décrit uniquement le côté SF2, en unités lisibles.

| Moment | Solde Alice | Autorisation de l’AMM | Réserve A |
| --- | ---: | ---: | ---: |
| Départ | 150 | 0 | 10 000 |
| Après confirmation de l’approbation | 150 | 100 | 10 000 |
| Après confirmation du swap | 50 | 0 | 10 100 |

Si Alice refuse le swap après la première confirmation, la ligne du milieu demeure. L’approbation était une transaction complète. L’interface relit l’autorisation et saute l’approbation si elle suffit déjà. Une déconnexion de l’application ne retire pas les autorisations données sur la chaîne.

### Passer de la saisie à Solidity

Avec 18 décimales, 1 SF2 représente 10¹⁸ unités. L’utilisateur écrit `1.25`, ethers produit `1250000000000000000n` en TypeScript, puis encode l’entier pour Solidity. Le suffixe `n` désigne un `bigint` JavaScript. Dans le code Solidity, `1000 ether` multiplie 1 000 par 10¹⁸. Le contexte précise s’il s’agit d’unités de TKB, de SF2 ou d’ETH.

Pourquoi éviter `Number` ? Ouvre la console du navigateur et compare ces deux expressions.

```js
1000000000000000000 + 1 === 1000000000000000000
1000000000000000000n + 1n === 1000000000000000000n
```

La première vaut `true`, la seconde `false`. Le premier calcul perd une unité. Dans [market.ts](frontend/src/market.ts), `parseAmount` vérifie le texte, les décimales, la positivité et la borne de `uint256`. `displayAmount` garde jusqu’à six décimales visibles et signale les très petites valeurs. Le contrat conserve la précision entière. Pour saisir un montant, utilise le point décimal sans séparateur de milliers.

**Mini-défi.** Le NFT numéro 0 est valide, mais un prix de 0 est refusé. Explique pourquoi il existe deux fonctions de conversion. **Correction.** Un identifiant peut être nul et doit être entier. Un prix doit être strictement positif et peut avoir des décimales selon le jeton.

<a id="c6"></a>
## 6. Obtenir des actifs et comprendre les pouvoirs de chacun

| Actif | Comment il apparaît | Qui contrôle sa création ? |
| --- | --- | --- |
| SF2 | Un million à la construction de SocialFii42 | Le propriétaire conserve une fonction `mint` |
| TKB | Quantité initiale passée au constructeur puis distributions | [TestTokenB](code/src/TestTokenB.sol) permet à chacun d’appeler son faucet |
| TZLP | Dépôt de liquidité | Seul l’AMM peut créer ou brûler ces parts |
| ZNFT | Création d’un NFT avec une URI descriptive | Seul le propriétaire de [TestNFT](code/src/TestNFT.sol) peut appeler `safeMint` |
| ETH de test | Financement natif du compte sur le réseau choisi | Hors du mécanisme ERC-20 de l’échange |

Le [distributeur SF2](code/src/SF2Faucet.sol) détient des pièces existantes. Il vérifie le prochain instant autorisé et son stock, programme l’attente suivante, transfère 1 000 SF2 et émet `Claimed`. Si le transfert échoue, l’attente enregistrée dans cette même transaction est annulée. La quantité totale de SF2 reste identique.

TKB crée 1 000 unités lisibles à chaque demande acceptée. Son offre totale augmente. Chaque distributeur applique séparément trois minutes d’attente par adresse selon `block.timestamp`. Plusieurs comptes peuvent donc épuiser le stock de SF2. Une minuterie affichée sur l’ordinateur ne décide jamais de l’acceptation.

Sur Anvil, `fundLocalWallet` vérifie notamment l’adresse de boucle locale, le réseau 31337 et l’identité annoncée du client Anvil. Il utilise un compte local déverrouillé pour envoyer 1 ETH de développement si le solde est inférieur à 0,01 ETH et si les autres contrôles passent. Sur Sepolia, prévois déjà du gas pour demander les jetons.

**Calcul rapide.** Un stock de 99 000 SF2 couvre 99 distributions de 1 000 SF2 sans réapprovisionnement. Pour vérifier ce stock, interroge `SF2.balanceOf(adresseDuDistributeur)`. Lire `reserveA()` te donnerait la quantité destinée aux échanges.

<a id="c7"></a>
## 7. Reconstruire le prix d’un swap

### Pourquoi une courbe ?

Dans un carnet d’ordres, un acheteur rencontre un vendeur qui a placé une offre. Ici, les fournisseurs ont déposé deux actifs à l’avance. Le trader traite avec cette réserve commune. Un **Automated Market Maker** applique une formule pour déterminer la sortie disponible.

Appelons `x` la réserve d’entrée et `y` la réserve de sortie. Pour SF2 vers TKB, `x = reserveA` et `y = reserveB`. Pour le sens inverse, échange leurs rôles. Le modèle sans frais cherche à conserver le produit `k = x × y`. Plus on retire de B, plus chaque unité supplémentaire de B devient chère en A.

### Retrouver la formule au tableau

On verse une entrée effective `e` et on reçoit `q`. La pool gagne `e` d’un côté et perd `q` de l’autre. En ignorant les arrondis pendant la démonstration algébrique, on obtient

```text
(x + e) × (y − q) = x × y
             y − q = x × y / (x + e)
                 q = y − x × y / (x + e)
                 q = e × y / (x + e)
```

Pourquoi garder la dernière forme ? Une division entière tronque son résultat. Avec `x = 10`, `y = 10` et `e = 1` en unités minimales, soustraire la division tronquée donne `10 − 9 = 1`. Diviser à la fin donne `floor(10 / 11) = 0`. La seconde méthode évite de distribuer une unité entière quand le résultat exact est inférieur à un. Le contrat refuse ensuite une sortie nulle.

### Suivre les 100 SF2 de départ

Dans [AMM.sol](code/src/AMM.sol), suis `swapAForB`, puis `_swapOutput`. Les constantes valent 3 et 100. `floor` signifie « arrondir à l’entier inférieur » dans la plus petite unité du jeton.

| Étape | Calcul en jetons lisibles |
| --- | --- |
| Réserves initiales | 10 000 SF2 et 10 000 TKB |
| Entrée prélevée | 100 SF2 |
| Entrée utilisée pour le calcul | 100 × 97 / 100 = 97 SF2 |
| Sortie | 97 × 10 000 / 10 097 ≈ 96,068139 TKB |
| Nouvelle réserve A | 10 000 + 100 = 10 100 SF2 |
| Nouvelle réserve B | 10 000 − 96,068139051203327721 = 9 903,931860948796672279 TKB |

La division entière intervient deux fois. Sur une entrée de 101 unités minimales, l’entrée effective vaut 97 unités. L’écart est de 4 unités. Dire que l’écart vaut toujours exactement 3 % oublierait les arrondis.

**Atelier reproductible.** Copie ce programme dans le terminal. Il calcule uniquement des entiers en local. Il ne demande ni connexion ni signature.

```bash
python3 - <<'PY'
unit = 10**18
reserve_in = reserve_out = 10_000 * unit
amount = 100 * unit
effective = amount * 97 // 100
output = effective * reserve_out // (reserve_in + effective)
after_in = reserve_in + amount
after_out = reserve_out - output
print(f"{output // unit}.{output % unit:018d} TKB")
assert output == 96_068_139_051_203_327_721
assert after_in * after_out >= reserve_in * reserve_out
PY
```

### Distinguer quatre notions à l’oral

1. **Prix instantané.** Avant le swap, `y / x = 1` TKB par SF2 pour cette paire aux mêmes décimales. C’est une pente locale avant frais. Si les décimales différaient, il faudrait convertir les réserves en unités comparables.
2. **Frais.** Les 3 SF2 exclus du calcul restent dans la pool. Les détenteurs de parts en bénéficient proportionnellement lors des retraits.
3. **Impact de prix.** Même avec 97 SF2 effectifs, on reçoit environ 0,931861 TKB de moins que les 97 attendus au prix instantané initial. La transaction elle-même change le rapport des réserves.
4. **Glissement entre estimation et exécution.** Si un autre swap passe avant le tien, le contrat applique les réserves disponibles à ton tour. La quantité obtenue peut s’écarter du devis affiché.

Le taux moyen réellement obtenu est d’environ 0,96068139 TKB par SF2 payé. Les frais de réseau en ETH ne sont pas inclus dans ce chiffre.

### Pourquoi le produit augmente-t-il ?

La formule calcule la sortie avec 97, puis la comptabilité enregistre 100. Avant arrondi, le nouveau produit vaut `k × (x + 100) / (x + 97)`. Le rapport dépasse 1. Arrondir la sortie vers le bas laisse encore un peu plus de B dans la pool. Le produit passe ici de 100 000 000 à environ 100 029 711,80 en unités lisibles au carré. Cette propriété concerne le swap. Un retrait peut réduire le produit.

**Défi corrigé.** Deux réserves valent 1 000 A et 2 000 B. Tu verses 100 B pour obtenir A. Choisis d’abord le dénominateur. On a `x = 2 000`, `y = 1 000`, donc `q = 97 × 1 000 / 2 097 ≈ 46,256557 A`. Si tu obtiens près de 177, tu as probablement inversé les réserves.

<a id="c8"></a>
## 8. Créer une pool et émettre les parts TZLP

Un fournisseur de liquidité, souvent appelé **LP**, accepte de mettre les deux actifs à disposition. Il reçoit des jetons TZLP transférables. Détenir `L` parts sur une offre totale `S` donne droit à la fraction `L / S` des réserves au moment du retrait.

### Premier dépôt

Quand aucune part n’existe, la formule proportionnelle diviserait par zéro. Le contrat choisit la moyenne géométrique, soit `floor(sqrt(A × B))`. Alice dépose 400 A et 900 B. Elle reçoit 600 parts et détient 100 % de la pool. Le prix instantané initial vaut 2,25 B par A.

La racine carrée est symétrique. Doubler les deux dépôts double également les parts initiales. Le déposant choisit le rapport de départ et aucun oracle externe ne vient le corriger. Une première valorisation mal choisie peut donc avantager d’autres traders.

### Dépôt suivant avec deux plafonds

Bob dispose de 100 A et 300 B. Il accepte de dépenser au maximum ces quantités. Pour garder le même prix, il faut préserver le rapport 400 pour 900.

```text
Parts possibles avec A = floor(100 × 600 / 400) = 150
Parts possibles avec B = floor(300 × 600 / 900) = 200
Parts attribuées       = min(150, 200)           = 150
A prélevé              = ceil(150 × 400 / 600)  = 100
B prélevé              = ceil(150 × 900 / 600)  = 225
```

Bob garde 75 B. La pool contient 500 A et 1 125 B pour 750 parts. Bob détient **150 / 750 = 20 %**. Diviser par les 600 parts d’avant le dépôt donnerait une réponse erronée.

### Du calcul au contrat

- `addLiquidity` exige le rapport exact après le premier dépôt. Le test `amountA × reserveB == amountB × reserveA` compare deux fractions sans les tronquer.
- `addLiquidityBalanced` reçoit deux plafonds et un minimum de parts. La division pour les parts arrondit vers le bas. La quantité à prélever pour les payer arrondit vers le haut, ce que représente `ceil`. Cela évite de créer une part insuffisamment financée.
- `_deposit` refuse zéro part, prélève les deux actifs, incrémente les réserves, crée les parts puis émet `LiquidityAdded`. Un échec du second prélèvement annule le premier dans cette transaction.
- L’interface appelle la version équilibrée avec `minLiquidity = 0n`. Le contrat sait vérifier un minimum, mais l’interface actuelle ne demande aucun seuil positif.

**Question de soutenance.** Bob a autorisé 300 B. Combien l’AMM peut-il encore dépenser après le dépôt si l’autorisation était exactement de 300 et que 225 ont été consommés ? **75 B.** L’autorisation et le solde restant sont deux compteurs indépendants qui coïncident ici.

<a id="c9"></a>
## 9. Retirer une partie ou la totalité de sa liquidité

Reprends la pool de 500 A et 1 125 B. Bob possède 150 parts sur 750. Il rend 60 parts. Le contrat lit l’offre **avant** de les détruire.

```text
A à recevoir = floor(60 × 500 / 750)   = 40
B à recevoir = floor(60 × 1125 / 750)  = 90
```

Après retrait, il reste 460 A, 1 035 B et 690 parts. Bob garde 90 parts. S’il retire immédiatement le reste, il reçoit 60 A et 135 B. Au total il récupère les 100 A et 225 B apportés dans cet exemple sans swap intermédiaire.

Dans `removeLiquidity`, le contrat refuse une quantité nulle, une offre vide ou une sortie arrondie à zéro. Il demande au LP de brûler les parts de l’appelant, réduit les réserves puis transfère les deux actifs. Le LP vérifie l’autorité de l’AMM et le solde disponible. Le retrait n’exige aucune approbation ERC-20 supplémentaire pour TZLP.

**Pourquoi un retrait total peut-il laisser des fonds ?** Retirer toutes *tes* parts laisse celles des autres. Si tu détiens les dernières parts, les deux réserves comptables peuvent tomber à zéro. Le prochain dépôt fixe alors un nouveau prix initial. Un excédent envoyé directement au contrat peut rester hors des réserves.

### Comprendre la perte impermanente

Compare deux stratégies fictives en utilisant B comme unité de valeur. Au départ, tu possèdes 100 A et 100 B, avec 1 A valant 1 B. Tu apportes le tout à une pool sans frais pour isoler l’effet du prix. Le marché extérieur passe à 4 B par A. Des échanges d’arbitrage rapprochent la pool de ce prix.

Résous `x × y = 10 000` et `y / x = 4`. La pool contient désormais 50 A et 200 B. Retirer donne une valeur de 400 B. Conserver simplement les actifs aurait donné 500 B. L’écart relatif vaut `400 / 500 − 1 = −20 %`. La valeur de la position a augmenté depuis le départ, tout en restant inférieure à celle de la conservation. Dans TokenZswap, les frais modifient ce calcul. Le contrat ne promet aucun rendement.

<a id="c10"></a>
## 10. Vendre un ERC-721 à prix fixe

Un NFT est identifié par le réseau, l’adresse de la collection et un numéro. Deux collections peuvent toutes les deux avoir un NFT numéro 0. Le numéro d’annonce est encore autre chose. Il identifie une offre précise dans cet AMM.

![Interface de vente à prix fixe sur Anvil](documentation/screenshots/marketplace.png)

### Exemple suivi de bout en bout

Alice propose le NFT 7 pour 25 TKB. Supposons que `nextListingId` vaille 12. L’interface vérifie `ownerOf(7)`, puis vérifie si l’AMM est déjà autorisé pour cet objet ou toute la collection. Si nécessaire, elle demande une approbation individuelle pour le numéro 7.

```mermaid
sequenceDiagram
    participant A as Alice
    participant N as Collection
    participant M as AMM
    participant B as Bob
    participant T as TKB
    A->>N: approve(AMM, 7)
    A->>M: listNFT(collection, 7, TKB, prix)
    M->>N: transfert Alice vers AMM
    Note over M: annonce 12 active
    alt Achat
        B->>T: approve(AMM, prix)
        B->>M: buyNFT(12)
        M->>T: paiement de Bob à Alice
        M->>N: transfert de AMM vers Bob
    else Annulation
        A->>M: cancelListing(12)
        M->>N: restitution à Alice
    end
```

Le prix de 25 TKB vaut `25 × 10¹⁸` unités. La mise en vente vérifie l’existence de code à l’adresse de collection, un prix positif, la devise A ou B et la propriété du vendeur. Après le transfert sécurisé, le contrat vérifie que la collection le déclare propriétaire. Il crée ensuite l’annonce avec `nextListingId++`. L’annonce reçoit 12 et le prochain numéro passe à 13.

| État | Propriétaire de 7 | Vendeur enregistré | Annonce 12 active |
| --- | --- | --- | --- |
| Après l’approbation seule | Alice | Aucune annonce créée | Non |
| Après la mise en vente | AMM | Alice | Oui |
| Après achat | Bob | Alice | Non |
| Si Alice avait annulé avant l’achat | Alice | Alice | Non |

Le **séquestre** signifie que l’AMM conserve le NFT durant la vente. Alice ne peut plus le déplacer à sa guise. Lors d’un achat, les TKB vont directement du compte de Bob à celui d’Alice. Aucun montant ne rejoint `reserveB`. Les frais de swap de 3 % ne s’appliquent pas à cette vente. Les participants paient toujours le gas de leurs transactions.

### Lire les annonces sans parcourir toute la chaîne

Un `mapping` n’offre aucune liste de clés. `getListings` part de `nextListingId`, lit au maximum douze numéros en ordre décroissant, filtre les annonces fermées et garde un curseur. Avec 26 annonces créées, les lots couvrent 25 à 14, puis 13 à 2, puis 1 et 0. Un premier lot vide peut cacher des offres plus anciennes.

**Exercice.** Alice annule et remet le même objet en vente à un autre prix. Un ancien bouton d’achat peut-il acheter la nouvelle offre ? **Correction.** L’ancien bouton cible le numéro fermé. Il provoque `InactiveListing`. La nouvelle offre a son propre numéro.

<a id="c11"></a>
## 11. Raisonner sur les erreurs et la sécurité

Prends une fonction et marque trois éléments dans le code. Quelles conditions vérifie-t-elle ? Quelles données change-t-elle ? Quels contrats externes appelle-t-elle ? C’est la méthode **Checks, Effects, Interactions**. Elle aide à comprendre ce qu’un contrat externe pourrait observer pendant un appel.

### Étude de cas sur buyNFT

Le contrat lit l’annonce, vérifie qu’elle est active, écrit `active = false`, demande le paiement puis livre le NFT. Le transfert sécurisé peut appeler du code chez un acheteur qui est lui-même un contrat. Une tentative de réentrer dans une fonction protégée pendant son exécution rencontre le verrou `nonReentrant`. L’annonce apparaît déjà fermée.

Si le destinataire refuse le NFT, l’erreur se propage. La désactivation et le paiement effectués dans la même transaction sont annulés. L’approbation accordée dans une transaction antérieure reste en place. Ce découpage explique à la fois la sécurité de l’achat et la nécessité de surveiller ses permissions.

Ne récite pas que toutes les fonctions appliquent exactement le même ordre. Dans `_deposit`, les prélèvements précèdent la mise à jour des réserves. Les swaps prélèvent aussi l’entrée avant la mise à jour. Le verrou et les hypothèses sur les deux jetons sont donc importants.

| Risque ou question | Réponse du code | Limite à connaître |
| --- | --- | --- |
| Un transfert ERC-20 échoue | `SafeERC20` propage l’échec signalé | Il ne garantit pas que la quantité reçue est exacte pour un jeton qui taxe les transferts |
| Un tiers veut annuler | Comparaison du vendeur avec `msg.sender` | Le contrôle doit fonctionner même sans interface |
| Deux acheteurs arrivent ensemble | Le premier achat réussi ferme l’annonce | Le second peut payer du gas pour une exécution rejetée |
| Un NFT arrive sans annonce | `onERC721Received` vérifie l’opérateur lors d’un transfert sécurisé | Un transfert simple peut contourner le callback et bloquer l’objet |
| Une collection ment sur son propriétaire | Le code consulte `ownerOf` avant et après le dépôt | La réponse dépend de la collection, dont il faut vérifier l’adresse |
| Des SF2 sont envoyés directement | Les réserves enregistrées demeurent inchangées | Le solde réel peut dépasser la réserve, sans mécanisme général de récupération |
| Le prix change avant inclusion | Le contrat recalcule la sortie | Les swaps n’ont ni montant minimal reçu ni échéance |
| Un produit intermédiaire est démesuré | Solidity vérifie les dépassements, `Math.mulDiv` aide pour certaines divisions | Les multiplications directes du dépôt initial ou du rapport peuvent échouer |

**Expérience mentale.** Si chacun pouvait appeler `LPToken.mint`, une personne sans dépôt pourrait créer des parts puis retirer des actifs. Montre la vérification `msg.sender == AMM` et explique ensuite pourquoi le choix du contrat autorisé est fixé à la construction.

**À retenir.** Le cours décrit les protections visibles et les tests du dépôt. Les jetons à offre réajustée automatiquement, ceux avec frais de transfert et les collections trompeuses sortent du modèle prévu. Ces tests ne constituent pas un audit.

<a id="c12"></a>
## 12. Lire le frontend comme un développeur React

### Du HTML à l’écran

Le navigateur reçoit [index.html](frontend/index.html). React prend le contrôle de l’élément racine grâce à `createRoot`. Dans [main.tsx](frontend/src/main.tsx), `ThemeProvider` transmet les couleurs et la typographie de Material UI aux composants. `CssBaseline` harmonise les styles initiaux. [styles.css](frontend/src/styles.css) définit entre autres la disposition et les adaptations aux écrans étroits.

Un fichier `.tsx` mélange du TypeScript et du JSX, une syntaxe pour décrire le rendu. Un composant reçoit des paramètres appelés **props**, lit éventuellement son état puis renvoie la description des éléments à afficher. Quand son état évolue, React réévalue le rendu concerné.

| Partie visible | Composant | Responsabilité |
| --- | --- | --- |
| Navigation, réseau, messages | [App](frontend/src/App.tsx) | Choisir la vue et partager la session |
| Sélection de l’extension | [WalletPicker](frontend/src/WalletPicker.tsx) | Proposer les portefeuilles détectés |
| Swap | [SwapPanel](frontend/src/Panels.tsx) | Changer le sens, estimer la sortie, valider le solde |
| Liquidity | [LiquidityPanel](frontend/src/Panels.tsx) | Saisir deux plafonds ou un montant de parts |
| NFT market | [MarketplacePanel](frontend/src/Panels.tsx) | Paginer, vendre, acheter ou annuler |
| History | [HistoryPanel](frontend/src/HistoryPanel.tsx) | Lire les événements, filtrer les transactions et tracer les réserves et le prix |
| Wallet | [WalletView](frontend/src/WalletView.tsx) | Lire l’ETH, les jetons connus et des ERC-20 ajoutés par adresse |

Ajouter un ERC-20 dans **Wallet** demande au site d’en lire le symbole, les décimales et le solde. Les adresses déjà suivies sont refusées. La liste supplémentaire vit dans l’état de l’application. La paire négociable reste définie à la construction du contrat.

### Quatre hooks et quatre problèmes concrets

```tsx
const [side, setSide] = useState<TokenSide>('A');
const [amount, setAmount] = useState('');
```

Pourquoi conserver la saisie dans une chaîne de caractères ? Un utilisateur efface le champ, commence par zéro ou tape un point avant de finir son nombre. Il faut représenter ces étapes sans perdre d’information. La conversion précise intervient quand on valide le texte.

- **useState** mémorise une donnée qui influence le rendu. `setSide('B')` change le jeton d’entrée et entraîne un nouveau calcul du devis.
- **useMemo** réutilise ici l’objet `market` tant que ses dépendances restent stables. Une nouvelle adresse ou chaîne doit conduire à un contexte adapté.
- **useEffect** synchronise le composant avec une ressource externe. Le chargement du manifeste et les abonnements au portefeuille sont deux effets séparés. Le nettoyage retire les anciens écouteurs.
- **useRef** garde une valeur mutable entre deux rendus. `running.current` change immédiatement pour empêcher deux lancements rapprochés, même avant le rendu du bouton désactivé.

Dans [market.ts](frontend/src/market.ts), le type `TokenSide = 'A' | 'B'` limite les choix à la compilation. Le type `TokenBalance` associe un symbole, un nombre de décimales et un solde `bigint`. L’intersection avec `{ reserve: bigint }` ajoute la réserve. Le JSON reçu par HTTP reste une donnée externe. Une conversion TypeScript `as Deployment` ne vérifie rien à l’exécution, d’où les contrôles de `loadDeployment`.

**Atelier.** Saisis `1.5`, inverse le sens puis efface le champ. Retrouve dans `SwapPanel` les variables qui changent. Cherche ensuite `previewSwap` pour l’affichage et `quoteSwap` pour la validation. Tu constateras que le devis se recalcule sans demander de signature.

<a id="c13"></a>
## 13. Découvrir le portefeuille et gérer les changements de compte

### De l’extension à la session

Une extension expose au navigateur un objet appelé **provider**. [wallets.ts](frontend/src/wallets.ts) envoie l’événement `eip6963:requestProvider` et écoute `eip6963:announceProvider`. Ce mécanisme permet à plusieurs extensions de se présenter. Le projet gère aussi les anciennes injections comme `window.ethereum` et élimine les doublons détectables.

L’interface EIP-1193 fournit notamment une méthode `request`. Lis `walletState` et `switchNetwork` dans [market.ts](frontend/src/market.ts).

| Requête | Question posée au portefeuille |
| --- | --- |
| `eth_accounts` | Quels comptes sont déjà accessibles à ce site ? |
| `eth_requestAccounts` | L’utilisateur accepte-t-il de partager un compte ? |
| `eth_chainId` | Sur quelle chaîne sommes-nous ? |
| `wallet_switchEthereumChain` | Peux-tu demander le changement de chaîne ? |
| `wallet_addEthereumChain` | Peux-tu présenter la configuration du réseau inconnu ? |
| `wallet_requestPermissions` | Peux-tu présenter à nouveau les permissions de compte ? |

La chaîne est souvent renvoyée en hexadécimal. `0xaa36a7` correspond à 11155111 et `0x7a69` à 31337. Ces deux identifiants tiennent dans un entier sûr de JavaScript. Cela explique pourquoi la conversion en `Number` est acceptable ici alors qu’elle ne convient pas aux montants.

Si le portefeuille signale un réseau inconnu avec le code 4902 et qu’une URL est configurée, l’application propose l’ajout puis redemande le changement. Un refus de l’utilisateur suit un autre chemin. L’écran ne peut pas forcer une signature.

### Course entre deux réponses asynchrones

Alice est connectée. Une lecture lente de son solde démarre. Tu passes sur Bob et la réponse de Bob arrive en premier. Si le code accepte ensuite aveuglément la réponse d’Alice, il affiche son solde sous le nom de Bob.

Dans [useMarket.ts](frontend/src/useMarket.ts), cherche `accountsChanged`, `chainChanged` et `disconnect`. Le compteur `request` écarte les réponses de synchronisation devenues anciennes. Les effets utilisent aussi une variable `active` qui devient fausse lors du nettoyage. Enfin, la comparaison `snapshot?.market === market` lie les données affichées à l’objet qui les a chargées.

Lorsque le réseau est incorrect, `wrongChain` empêche la création du service de marché. Avant chaque envoi, `checkWallet` relit le compte et la chaîne. C’est utile si tu changes de compte après avoir approuvé SF2 et avant la demande de swap.

**Manipulation sans achat.** Connecte un compte de test, change de compte puis déconnecte-toi du site. Observe les soldes. Une déconnexion locale vide la session React. Vérifie séparément les permissions dans l’extension et les autorisations de dépense sur la chaîne.

<a id="c14"></a>
## 14. Suivre un clic de bout en bout avec ethers

Garde ouverts [Panels.tsx](frontend/src/Panels.tsx), [useMarket.ts](frontend/src/useMarket.ts), [market.ts](frontend/src/market.ts) et [AMM.sol](code/src/AMM.sol). Recherche les noms de fonctions dans cet ordre.

```mermaid
sequenceDiagram
    participant U as SwapPanel
    participant H as useMarket
    participant E as market.ts
    participant W as Portefeuille
    participant C as Contrats
    U->>E: previewSwap sur les réserves affichées
    E-->>U: estimation locale
    U->>H: transact
    H->>E: swap
    E->>C: lecture allowance via le provider
    opt Autorisation insuffisante
        E->>W: demander approve
        W->>C: transaction sur le jeton
        C-->>E: reçu après inclusion
    end
    E->>W: demander swapAForB
    W->>C: transaction sur AMM
    C-->>E: reçu après inclusion
    E-->>H: action terminée
    H->>E: nouvelle lecture getPool
    E-->>U: soldes et réserves actualisés via React
```

### Distinguer les objets ethers

`BrowserProvider` adapte le portefeuille aux méthodes ethers. Un objet `Contract` associe adresse, ABI et moyen d’interaction. Avec un provider, il sait interroger l’état. Le **signer** représente le compte qui peut autoriser un envoi par le portefeuille. L’expression `token.connect(signer)` donne un contrat capable de demander cet envoi. Le signeur ne livre aucune clé à React.

### Débogage pas à pas

1. **Saisie.** `SwapPanel` sélectionne le côté, appelle `parseAmount` et utilise `previewSwap` pour afficher la sortie, les frais et l’impact. Le calcul emploie les frais lus sur le contrat.
2. **Soumission.** `spend` vérifie le montant et le solde. `transact` verrouille l’action, efface les anciens messages et marque la phase `preparing`.
3. **Approbation.** `swap` attend `approve`. Si l’autorisation est insuffisante, `submit` vérifie le compte, obtient le signer et signale la phase `wallet`.
4. **Attente.** Une fois l’envoi accepté, la phase devient `pending` avec le hash. `tx.wait()` attend le reçu. Le code accepte également un remplacement confirmé avec succès si ethers ne le marque pas comme annulé.
5. **Échange.** Une autre exécution de `submit` appelle `swapAForB` ou `swapBForA`. L’argument contient l’entrée. La sortie affichée ne figure pas parmi les arguments. Le contrat la recalcule.
6. **Actualisation.** Dans le bloc `finally`, `transact` libère le verrou et incrémente `revision`, y compris en cas d’erreur. Une approbation peut avoir abouti avant un échec ultérieur.
7. **Lecture.** `getPool` regroupe des lectures indépendantes avec `Promise.all`. Il récupère réserves et frais, puis les données de SF2, TKB et TZLP. Des appels parallèles réduisent l’attente sans garantir qu’ils proviennent tous du même bloc.

Dans une fonction `async`, `await` suspend la suite de cette fonction jusqu’au résultat de la promesse. Le navigateur peut continuer à dessiner et à recevoir des événements. C’est pourquoi il faut traiter les changements de compte pendant l’attente.

### Combien de confirmations de transaction prévoir ?

| Action isolée | Si les autorisations nécessaires existent | Si toutes manquent |
| --- | ---: | ---: |
| Échange | 1 | 2 |
| Dépôt de deux jetons | 1 | 3 |
| Retrait de parts | 1 | 1 |
| Mise en vente d’un NFT | 1 | 2 |
| Achat d’un NFT | 1 | 2 |
| Annulation par le vendeur | 1 | 1 |

Ces nombres supposent des actions réussies. Les demandes de connexion et de changement de réseau peuvent ouvrir d’autres fenêtres sans créer de transaction.

**Retour aux questions de départ.** Modifier le texte affiché change la page locale. Pour les réserves initiales du chapitre 7 et une entrée inchangée de 100 SF2, la sortie reste 96,068139051203327721 TKB. Un changement des réserves avant inclusion, en revanche, modifie le calcul réel.

<a id="c15"></a>
## 15. Vérifier les données sans faire confiance à l’écran

### Atelier HTTP avec le navigateur

Dans les outils de développement, ouvre **Network**, recharge la page et filtre sur `deployment.json`. Vérifie le statut HTTP, l’en-tête de cache et la réponse JSON. [nginx.conf](frontend/nginx.conf) associe cette URL au fichier monté dans le conteneur. Le navigateur demande également de ne pas réutiliser une réponse en cache.

Dans le terminal, après `make demo`, exécute

```bash
curl -fsS http://127.0.0.1:8080/health
curl -fsS http://127.0.0.1:8080/deployment.json | python3 -c '
import json, sys
data = json.load(sys.stdin)
print(data["chainId"])
for key in ("amm", "tokenA", "tokenB", "lp", "nft", "sf2Faucet"):
    print(key, data[key]["address"], len(data[key]["abi"]))
'
```

Un résultat `ok` sur la première route prouve que le serveur répond. La seconde permet de vérifier la configuration. Aucune des deux ne garantit que le RPC fonctionne. L’ABI peut contenir des événements, des erreurs et des constructeurs. Sa longueur ne compte donc pas uniquement les fonctions.

### Atelier RPC en lecture seule avec Cast

Avec Foundry installé et un accès réseau, utilise les valeurs du [manifeste de démonstration](deployment/sepolia/deployment.json). Compare les adresses en entier. Si le réseau ne correspond pas, interromps le contrôle et vérifie la configuration.

```bash
RPC=https://ethereum-sepolia-rpc.publicnode.com
AMM=0x974FC682cd619433DfFB3038bBC7aB7C78CdD7A1
cast chain-id --rpc-url "$RPC"
cast call "$AMM" 'tokenA()(address)' --rpc-url "$RPC"
cast call "$AMM" 'tokenB()(address)' --rpc-url "$RPC"
cast call "$AMM" 'lpToken()(address)' --rpc-url "$RPC"
cast call "$AMM" 'FEE_PERCENT()(uint256)' --rpc-url "$RPC"
cast call "$AMM" 'reserveA()(uint256)' --rpc-url "$RPC"
cast call "$AMM" 'reserveB()(uint256)' --rpc-url "$RPC"
cast call "$AMM" 'nextListingId()(uint256)' --rpc-url "$RPC"
```

Dans `reserveA()(uint256)`, la première paire de parenthèses signifie que la fonction ne reçoit aucun argument. La seconde décrit le type du résultat à décoder. Pour lire les deux réserves au même instant, mémorise un numéro avec `BLOCK=$(cast block-number --rpc-url "$RPC")` puis ajoute `--block "$BLOCK"` aux deux appels de réserve.

### Savoir lire un événement

Ouvre un reçu de swap disponible sur un explorateur ou une trace Forge locale. Repère d’abord l’adresse qui a émis chaque événement. Le jeton d’entrée émet un `Transfer`, le jeton de sortie en émet un autre et l’AMM publie `Swap`. Les champs `indexed` facilitent le filtrage des logs, par exemple par trader. Une transaction peut contenir plusieurs journaux. Son hash seul ne suffit donc pas à désigner un événement précis.

| Question | Où regarder ? |
| --- | --- |
| Combien la pool comptabilise-t-elle maintenant ? | `reserveA()` et `reserveB()` sur l’AMM |
| Combien de SF2 l’adresse détient-elle vraiment ? | `balanceOf(AMM)` sur le contrat SF2 |
| Qui possède actuellement le NFT ? | `ownerOf(tokenId)` sur la collection |
| Qui l’avait proposé et à quel prix ? | `listings(listingId)` ou `NFTListed` |
| La vente a-t-elle abouti ou été annulée ? | `NFTPurchased` ou `NFTListingCancelled` émis par cet AMM |

**Piège.** `active == false` ne précise pas à lui seul si l’annonce a été vendue, annulée ou n’a jamais existé. Les événements et le compteur donnent le contexte.

<a id="c16"></a>
## 16. Comprendre la fabrication et le déploiement

Pour la soutenance, donne au correcteur le [guide de déploiement en anglais](documentation/deploy.md). Si tu crées une nouvelle pool avec MetaMask, vérifie que l’adresse de l’AMM servie par Vite correspond à celle du fichier téléchargé. Relancer `make demo` afficherait la pool de démonstration d’origine.

### Que fait vraiment make demo ?

GNU Make lit une cible du [Makefile](Makefile) et exécute ses commandes. Une cible marquée `.PHONY` représente une action à exécuter même si un fichier du même nom existe.

1. [check_demo.py](deployment/scripts/check_demo.py) lit le manifeste de démonstration et contrôle la chaîne et l’adresse attendue de l’AMM.
2. [Compose](deployment/compose.yaml) démarre le service frontend avec le répertoire Sepolia monté en lecture seule. La variable `MANIFEST_DIR` sélectionne le répertoire. L’option `--no-deps` permet de limiter le lancement au frontend.
3. Le [Dockerfile du frontend](frontend/Dockerfile) utilise une première étape Node pour installer les versions verrouillées avec `npm ci`, vérifier les types et produire les fichiers Vite. Une seconde étape Nginx les sert. Le navigateur exécute le JavaScript construit.
4. Le script attend que la page réponde et compare les octets du manifeste servi avec ceux du fichier attendu. Une réinitialisation de connexion pendant le démarrage peut être temporaire. Une configuration différente doit interrompre le contrôle.

Un **volume monté** rend un chemin de l’hôte accessible dans le conteneur. Le suffixe `:ro` signifie lecture seule depuis celui-ci. Le port publié sur `127.0.0.1` est destiné au poste local. Le Makefile essaie `docker compose` puis la commande autonome `docker-compose`. Sur un poste ancien, il faut vérifier la disponibilité de Compose et la prise en charge du format du fichier.

### Que change make up ?

Le [conteneur de chaîne](code/Dockerfile) exécute Anvil. Le Makefile attend que Cast retrouve le réseau 31337. Il recherche ensuite un déploiement local réutilisable en contrôlant notamment une lecture de `tokenA()`. Si nécessaire, Foundry exécute le [script de création](code/script/DeployTokenZswap.s.sol) sur cette chaîne. [export_frontend.py](deployment/scripts/export_frontend.py) exploite les traces de diffusion et les artefacts compilés pour produire le manifeste du navigateur.

Sur Anvil, le script crée une instance de SF2. Sur Sepolia, il réutilise le contrat Tokenizer existant. Ensuite viennent TKB, la collection NFT, l’AMM qui crée lui-même TZLP et le distributeur SF2. Le scénario initial transfère 100 000 SF2 au distributeur, approuve puis dépose 10 000 unités de chaque actif, crée le NFT 0 et le propose pour 25 TKB. Après d’autres transactions, le réseau peut avoir un état différent.

### Quelle commande choisir devant le jury ?

| Commande | Usage et effet |
| --- | --- |
| `make demo` | Servir l’échange Sepolia déjà configuré |
| `make up` | Préparer l’environnement local Anvil |
| `make deploy-local` | Créer de nouveaux contrats sur un Anvil actif. Les anciennes adresses et permissions peuvent devenir obsolètes pour l’interface |
| `make deploy` | Installer les dépendances du frontend et démarrer l’assistant de création Sepolia sur le port 4174 |
| `make up-sepolia` | Utiliser un enregistrement de diffusion Foundry Sepolia préexistant après vérification du RPC |
| `make deploy-sepolia` | Diffuser de vraies transactions de testnet avec Foundry. À réserver à un déploiement explicitement décidé |
| `make down` | Arrêter les services Compose du projet |

L’[assistant MetaMask](frontend/sepolia/Deployer.tsx) sépare les onze transactions de création et d’initialisation sur Sepolia. [deployment.ts](frontend/sepolia/deployment.ts) contient la logique associée. Les quatre premières créent les contrats principaux, la cinquième finance le distributeur, les trois suivantes préparent et alimentent la pool, les trois dernières créent, approuvent et listent le NFT. Le propriétaire signe les étapes. Pour montrer le site déjà déployé, reste sur `make demo`.

[wallet_bundle.py](deployment/scripts/wallet_bundle.py) prépare les données de compilation nécessaires à l’assistant. Les [scripts Etherscan](frontend/scripts/verify-sepolia.mjs) permettent de contrôler la configuration et de soumettre les sources à la vérification. Vérifier des sources aide à comparer code et déploiement. Cela ne garantit pas la sûreté de la logique. Le [workflow Vercel](.github/workflows/vercel.yml) concerne la distribution du frontend. Publier des fichiers web et créer des contrats sont deux opérations distinctes.

<a id="c17"></a>
## 17. Tester comme un ingénieur et diagnostiquer une panne

### Choisir le bon test

| Niveau | Fichiers à ouvrir | Ce que tu peux démontrer |
| --- | --- | --- |
| Unitaire Solidity | [TestAMM](code/test/TestAMM.t.sol) et [TestLPToken](code/test/TestLPToken.t.sol) | Calcul des frais, arrondis, dépôts, retraits, droits de création |
| Intégration de contrats | [TestMarketplace](code/test/TestMarketplace.t.sol) et [TestDeployment](code/test/TestDeployment.t.sol) | Transfert simultané de valeur, séquestre et initialisation |
| Actifs | [TestSF2](code/test/TestSF2.t.sol), [TestTokenB](code/test/TestTokenB.t.sol), [TestNFT](code/test/TestNFT.t.sol) | Distribution, permissions et propriété |
| Invariants | [PoolInvariant](code/test/PoolInvariant.t.sol) | Propriétés conservées sur des suites d’opérations |
| Déploiement Python | [test_demo](deployment/scripts/test_demo.py), [test_export_frontend](deployment/scripts/test_export_frontend.py) | Mauvais manifeste, démarrage du serveur et export |
| Logique TypeScript | [market.test.ts](frontend/src/market.test.ts) et [market-contract.test.ts](frontend/src/market-contract.test.ts) | Conversion exacte, devis, appels au portefeuille et aux contrats |
| Interface | [App.test.tsx](frontend/src/App.test.tsx) et [deployment.test.tsx](frontend/sepolia/deployment.test.tsx) | Comportement des écrans et de l’assistant |
| Navigateur | [exchange.spec.ts](frontend/e2e/exchange.spec.ts) | Parcours complets avec portefeuilles contrôlés et Anvil |

Pour lire un test, découpe-le en trois parties. **Préparer** les soldes et les rôles. **Agir** en appelant une fonction métier. **Vérifier** ce qui a changé et ce qui devait rester identique. Un test d’achat doit notamment vérifier le propriétaire, le paiement et l’indépendance des réserves.

### Première trace Forge

Avec Foundry et les dépendances du dépôt disponibles, exécute depuis la racine

```bash
(cd code && forge test --match-test testSwapAForBAppliesFee -vvvv)
(cd code && forge test --match-test testBuyerThatCannotReceiveNFTDoesNotPay -vvvv)
(cd code && forge test --match-contract PoolInvariant)
```

Dans la première trace, cherche les appels de transfert et l’événement `Swap`. Tu liras une sortie de **88,422971741112123974 TKB** pour 100 SF2. Ce test démarre avec 1 000 jetons de chaque côté, dix fois moins qu’au chapitre 7. Le calcul devient donc `97 × 1 000 / 1 097`. La comparaison illustre l’effet de la profondeur de la pool sur le prix.

Dans la seconde trace, cherche le refus de livraison puis les vérifications après l’échec attendu. Un test qui exige un retour en erreur doit lui-même réussir lorsque le contrat refuse correctement l’opération.

Le **fuzzing** génère plusieurs entrées pour un test paramétré. Un test d’**invariant** enchaîne plusieurs actions et vérifie une propriété au fil de l’exécution. [foundry.toml](code/foundry.toml) configure ici 128 séquences de profondeur 64. L’acteur effectue des swaps, dépôts et retraits bornés. Le test vérifie notamment que le produit ne diminue pas pendant un swap et que `reserveA × reserveB ≥ totalSupplyLP²`.

**Question difficile.** Le test affirme que les soldes sont égaux aux réserves. Pourquoi le cours dit-il qu’un don peut les rendre différents ? L’acteur du test d’invariant n’effectue aucun don. Un autre scénario, `testMissingApprovalAndDonation`, élargit l’ensemble des opérations. Une propriété dépend toujours de ses hypothèses.

### Commandes de travail

Pour les tests frontend, utilise une version Node compatible avec [package.json](frontend/package.json), par exemple celle de la CI, et installe les dépendances verrouillées dans `frontend`. La démo Docker n’exige pas cette installation locale.

```bash
make test-deployment
make test-etherscan
make test-contracts
make test-frontend
```

`make test` regroupe ces quatre familles. Le parcours `make test-e2e` reste séparé. Il exige Chromium pour Playwright et une instance Anvil jetable fraîchement initialisée. Les tests achètent notamment l’annonce de départ et modifient les soldes. Ne les lance pas sur ta session de démonstration en cours.

Les workflows [contracts.yml](.github/workflows/contracts.yml) et [frontend.yml](.github/workflows/frontend.yml) automatisent plusieurs contrôles, dont formatage, compilation, tests et parcours navigateur. [vite.config.ts](frontend/vite.config.ts) fixe un seuil de 90 % de lignes sur le périmètre frontend mesuré. Couvrir une ligne signifie l’avoir exécutée. Il faut encore des assertions qui échoueraient si le résultat était faux.

### Diagnostic en cinq minutes

| Symptôme | Premier contrôle | Étape suivante |
| --- | --- | --- |
| La page affiche Anvil avant la démo Sepolia | Lire le `chainId` de `/deployment.json` | Si tu souhaites basculer, relancer `make demo`, recharger puis changer le réseau du portefeuille |
| Les réserves affichent des tirets | Vérifier le compte autorisé et le réseau | Cliquer sur **Refresh pool**, vérifier les lectures RPC |
| Un dépôt semble sans effet | Vérifier la dernière fonction confirmée | Après les approbations, chercher `addLiquidityBalanced`, `LiquidityAdded` et le solde TZLP |
| Le bouton propose **Cancel listing** | Comparer l’adresse du compte avec celle du vendeur | Utiliser un autre compte de test pour acheter |
| Le bouton indique **Insufficient balance** | Vérifier la devise demandée | Un prix en TKB exige des TKB, même avec beaucoup de SF2 |
| L’achat reste en attente | Identifier le contrat destinataire et le reçu | Distinguer une approbation réussie d’un appel `buyNFT` confirmé |
| Aucune offre visible | Lire `nextListingId` et les annonces | Vérifier les pages précédentes et la propriété effective du NFT |
| Erreurs 4001 ou 4100 | Distinguer refus et accès non accordé | Respecter le refus ou renouveler volontairement la permission |
| Demande de jetons refusée | Vérifier ETH natif, délai et stock | Attendre le prochain bloc admissible ou contrôler le distributeur SF2 |

Avant de recommencer une action, cherche le reçu de la précédente. Réinitialiser la chaîne ferait disparaître des indices utiles.

<a id="c18"></a>
## 18. Travaux pratiques corrigés

Effectue les manipulations qui modifient l’état sur une instance Anvil de travail. Utilise deux comptes de test distincts. Note les résultats avant et après chaque étape. Pour le premier passage, masque les corrections.

### TP 1 · Prouver un dépôt de 300

Sur une pool initiale de 10 000 SF2, 10 000 TKB et 10 000 TZLP, un compte sans parts réclame 1 000 SF2 et 1 000 TKB. Dans **Liquidity**, il choisit **Deposit**, saisit 300 dans chacun des deux champs et valide les demandes. Prédis les deux soldes, les réserves, l’offre globale de parts et le pourcentage du déposant.

<details>
<summary>Correction et vérification sur la chaîne</summary>

Le compte garde 700 SF2 et 700 TKB. Les réserves passent à 10 300 de chaque côté. L’offre de parts atteint 10 300 TZLP et le déposant en détient 300. Il possède environ 2,9126 % de la pool. Pour vérifier ce calcul, appelle `balanceOf(compte)` sur TZLP puis `totalSupply()` sur le même contrat. La zone **Your LP shares** montre le solde individuel.

Sur le réseau local observé pendant la rédaction, les deux réserves et l’offre de parts valaient effectivement 10 300 après le dépôt. Ces valeurs illustrent un état ponctuel. Elles ne constituent pas les valeurs par défaut d’Anvil.

</details>

### TP 2 · Prédire puis vérifier un échange

Sur une pool symétrique, simule 100 SF2 avec le programme du chapitre 7 en remplaçant les réserves par tes valeurs. Compare avec le devis du navigateur. Sur Anvil, valide le swap, puis relève les réserves avant de faire un nouvel échange.

<details>
<summary>Correction</summary>

La réserve d’entrée gagne exactement 100 SF2. Celle de sortie perd la quantité calculée avec 97 SF2 effectifs. L’offre de TZLP reste la même. En répétant immédiatement le même échange, tu obtiendras moins de TKB si aucune autre opération n’intervient. La réserve d’entrée a augmenté et celle de sortie a diminué.

</details>

### TP 3 · Retirer après un swap

Retire une partie de tes parts avec **Withdraw**. Note les quantités reçues. Utilise ensuite **Use all LP shares** pour récupérer le reste. Explique pourquoi tu ne récupères pas forcément les quantités exactes apportées.

<details>
<summary>Correction</summary>

Les parts représentent une fraction des réserves actuelles. Chaque swap en change la composition et ajoute des frais à la pool. Un retrait partiel diminue aussi l’offre totale de parts. Recalcule la fraction avant le second retrait. Un solde personnel nul ne signifie pas que la pool est vide.

</details>

### TP 4 · Démontrer l’indépendance du marché NFT

Sur un Anvil initialisé avec l’annonce de départ, choisis un acheteur distinct du vendeur. Prévois du gas et au moins 25 TKB. Note les réserves. Achète le NFT 0, remets-le en vente pour 12 SF2 et annule l’annonce. Remets-le en vente puis achète-le depuis un second compte disposant de SF2. Actualise les deux écrans.

<details>
<summary>Correction</summary>

Après le premier achat, l’acheteur est propriétaire. À chaque mise en vente, le propriétaire devient l’AMM. L’annulation rend le NFT au premier acheteur. Le dernier achat donne l’objet au second compte et augmente le solde SF2 du vendeur de 12. Les numéros d’annonce changent. Le numéro du NFT reste 0. En l’absence d’autres opérations, les réserves et l’offre de parts demeurent identiques.

</details>

### TP 5 · Concevoir une amélioration sans modifier les contrats

Le devis vaut 96 TKB. L’utilisateur veut recevoir au moins 95 TKB. Où placer la règle pour qu’une autre interface ne puisse pas la contourner pour cette transaction ?

<details>
<summary>Correction de conception</summary>

Il faudrait transmettre un minimum à l’appel de swap et vérifier dans le contrat que la sortie recalculée atteint ce seuil. Une échéance pourrait limiter la durée de validité. Il faudrait adapter les deux sens, l’ABI, l’interface, le déploiement et les tests. Prévois trois cas pour le minimum, avec une sortie supérieure, égale ou inférieure au seuil. Dans le dernier cas, vérifie que les réserves et les soldes restent inchangés. Cette amélioration n’est pas incluse dans les swaps actuels.

</details>

<a id="c19"></a>
## 19. Soutenance blanche

### Proposition de démonstration en cinq minutes

| Temps indicatif | Ce que tu montres | Ce que tu expliques |
| --- | --- | --- |
| 0 à 1 min | Réseau, manifeste et compte de test | Différence entre hébergement local, portefeuille et chaîne |
| 1 à 2 min | Montant, devis et demande d’approbation | Calcul de sortie, frais et autorisation |
| 2 à 3 min | Réserves et parts avant et après dépôt | Plafonds, ratio, création et destruction des parts |
| 3 à 4 min | Propriétaire du NFT et annonce | Séquestre, prix choisi et paiement direct |
| 4 à 5 min | Trace Forge et limites connues | Ce que prouve le test et ce qu’il reste à améliorer |

Sur Sepolia, la confirmation peut prendre plus longtemps. Pendant l’attente, montre le hash et le code correspondant. Prépare deux comptes avec du gas et les jetons nécessaires. Vérifie à l’avance qu’une annonce est encore disponible ou que tu possèdes un NFT de test à proposer. Le NFT de départ peut déjà avoir changé de propriétaire.

### Douze questions à travailler à voix haute

1. **Pourquoi Sepolia dans un projet qui évoque BNB Chain ?** Le préambule autorise un testnet public au choix. Le projet réutilise son SF2 sur Sepolia.
2. **Le marché NFT est-il facultatif ?** La clarification de la partie IV.1 l’intègre au périmètre obligatoire malgré la formulation du préambule. L’AMM contient les deux mécaniques.
3. **Pourquoi 3 % ?** Les constantes du contrat donnent 3 sur 100, dans la plage demandée de 1 à 10 %. Ce choix ne démontre aucun optimum économique.
4. **Qui définit le premier prix ?** Le premier fournisseur choisit les deux quantités. Le rapport initial détermine le prix marginal.
5. **Que devient le produit après un dépôt ?** Les réserves augmentent, donc le produit aussi. Il faut distinguer les apports et retraits des swaps.
6. **Comment prouver qu’un retrait est proportionnel ?** Montre le calcul avec l’offre avant destruction et l’arrondi inférieur sur les deux actifs.
7. **Peut-on donner ses droits de retrait ?** Oui, en transférant les TZLP. Le détenteur actuel peut les retirer.
8. **Que reste-t-il après un refus MetaMask ?** Identifie la demande refusée et les transactions précédemment confirmées. Une autorisation antérieure peut subsister.
9. **Pourquoi ne pas utiliser le symbole SF2 comme identifiant ?** Plusieurs contrats peuvent publier le même symbole. Vérifie réseau et adresse.
10. **Comment sais-tu qu’une vente ne modifie pas la pool ?** Montre le paiement direct au vendeur, puis le test `testFuzzPurchaseLeavesPoolBalancesAndReservesUnchanged`.
11. **Un NFT reçu par transfert simple devient-il une annonce ?** Non. Seule la mise en vente crée l’enregistrement et les conditions de vente.
12. **Que se passe-t-il si le frontend ment sur le prix ?** Le contrat recalcule la sortie. L’utilisateur doit aussi contrôler la cible et l’entrée demandées dans le portefeuille. Le swap actuel n’impose aucune sortie minimale.

Pour retrouver les références de chaque exigence, consulte la [matrice de vérification](documentation/requirements.md). Le sujet officiel v1.1 reste la référence pour l’évaluation.

<a id="c20"></a>
## 20. Fiche de révision avant de fermer l’éditeur

### Huit mots à savoir expliquer sans lire

| Terme | Définition à reformuler |
| --- | --- |
| AMM | Contrat qui échange des actifs contre des réserves selon une formule |
| ABI | Description des appels et données utilisables par un programme client |
| Allowance | Autorisation de dépense accordée à une adresse sur un jeton donné |
| Faucet | Mécanisme de distribution d’actifs de test |
| LP | Fournisseur de liquidité ou, selon le contexte, jeton représentant sa part |
| Escrow | Conservation temporaire d’un actif sous des conditions programmées |
| Revert | Annulation des modifications de l’exécution en échec |
| Invariant | Propriété qui reste vraie dans un ensemble défini de situations |

### Les formules à reproduire sur une feuille

```text
Entrée effective = floor(entrée × 97 / 100)
Sortie            = floor(entrée effective × réserve sortie / (réserve entrée + entrée effective))
Premières parts   = floor(sqrt(A × B))
Parts suivantes   = min(floor(maxA × S / x), floor(maxB × S / y))
Actif à prélever  = ceil(parts créées × réserve / S)
Actif à restituer = floor(parts brûlées × réserve / S)
```

Ici, x et y sont les réserves de A et B, et S est l’offre de parts avant l’opération. Les divisions arrondies portent sur des unités minimales.

### Autoévaluation

- [ ] Je sais retrouver le réseau du site et celui du portefeuille séparément.
- [ ] Je peux dessiner le trajet d’un clic depuis le composant jusqu’au contrat et au reçu.
- [ ] Je peux prédire les soldes, les réserves et les autorisations après chaque signature.
- [ ] Je peux calculer un échange dans les deux sens et expliquer les arrondis.
- [ ] Je peux justifier la quantité de parts reçues et le résultat d’un retrait.
- [ ] Je peux suivre un NFT par collection et numéro, puis distinguer ses annonces successives.
- [ ] Je peux expliquer un échec attendu dans une trace Forge.
- [ ] Je connais au moins trois limites actuelles et les tests à ajouter pour une amélioration.

**Exercice de synthèse.** Ferme le cours. Demande à un camarade de choisir une action au hasard dans l’interface. Avant de cliquer, annonce le contrat appelé, les permissions nécessaires, le nombre de transactions, les valeurs qui doivent changer et celles qui doivent rester identiques. Vérifie ensuite ta prédiction. C’est la meilleure façon de repérer le chapitre que tu dois reprendre.

<a id="c21"></a>
## 21. Bonus · Calculer l’impact sur le prix avant de signer

**Objectif.** Un camarade te dit que perdre presque quatre TKB sur un devis à 100 SF2 signifie que les frais sont de 4 %. Montre-lui les trois lignes du formulaire et explique ce que chacune mesure.

![Devis avec séparation des frais et de l’impact](documentation/screenshots/swap.png)

### Étape 1 · Définir la comparaison

Tu disposes de 100 SF2. La pool contient 10 000 SF2 et 10 000 TKB. Après application des frais, 97 SF2 participent au calcul. À l’instant précédant le swap, une quantité infinitésimale obtiendrait un taux de 1 TKB par SF2 avant frais. Si le taux restait identique sur toute la commande, tu recevrais donc 97 TKB.

Le calcul du chapitre 7 donne en réalité 96,068139051203327721 TKB. L’écart lié à la courbe est d’environ 0,931861 TKB. Pour le transformer en pourcentage, divise par la sortie de référence de 97 TKB. Tu obtiens environ **0,96068 %**, affiché **0.96%**. Les frais affichés séparément valent **3 SF2**.

### Étape 2 · Simplifier la formule pour éviter des erreurs de précision

Appelle `x` la réserve d’entrée, `y` la réserve de sortie et `e` le montant effectif après la première division entière. Avant le dernier arrondi du contrat, le taux moyen est la quantité reçue divisée par `e`.

```text
Taux initial       = y / x
Taux moyen         = (e × y / (x + e)) / e = y / (x + e)
Impact relatif     = 1 − taux moyen / taux initial
                   = 1 − x / (x + e)
                   = e / (x + e)
```

Pourquoi `y` disparaît-il ? Si on double uniquement la réserve de sortie, le taux initial et le taux moyen doublent ensemble. Leur rapport reste identique. Pour le sens inverse, la réserve d’entrée devient celle de TKB. L’effet relatif peut alors changer.

Dans [market.ts](frontend/src/market.ts), retrouve `previewSwap`. La fonction calcule d’abord la quantité réellement attendue avec les deux divisions entières. Si elle vaut zéro, aucun impact exploitable n’est présenté. Pour mesurer la seule contribution de la courbe, elle exclut le dernier arrondi de la sortie du calcul de l’impact.

### Étape 3 · Comprendre les points de base

Un point de base vaut 0,01 %. Un rapport égal à 1 correspond donc à 10 000 points de base. Pour arrondir un quotient positif à l’entier le plus proche avec des entiers, ajoute la moitié du dénominateur avant de diviser.

```ts
const denominator = input + effective;
const bps = (effective * 10_000n + denominator / 2n) / denominator;
```

Si `bps` vaut 96, on affiche 0,96 %. Pour une commande minuscule dont l’impact positif s’arrondit à zéro, le site affiche `<0.01%`. À l’autre extrême, il affiche `>99.99%`. Les montants financiers restent en `bigint` pendant tout le calcul.

### TP corrigé · Comparer deux ordres

Sur une réserve d’entrée de 10 000, compare des saisies de 100 puis 1 000, sans signer entre les deux. Quel ordre déplace le plus le prix ?

**Correction.** Le premier utilise `97 / 10 097`, environ 0,96 %. Le second utilise `970 / 10 970`, environ 8,84 %. Les deux subissent le même taux de frais de 3 %. Multiplier l’entrée par dix ne multiplie pas exactement l’impact par dix, puisque le dénominateur change aussi.

**À défendre devant le jury.** Cette estimation aide à décider avant de signer. Elle ne modifie aucun argument du swap et ne permet pas de refuser automatiquement un prix défavorable. Pour cette protection, reprends le TP 5 du chapitre 18.

<a id="c22"></a>
## 22. Bonus · Transformer les journaux Ethereum en historique

**Objectif.** Retrouver les actions de ton compte, y compris les ventes pour lesquelles c’est l’acheteur qui a envoyé la transaction. Ouvre **History**, puis [history.ts](frontend/src/history.ts) et [HistoryPanel.tsx](frontend/src/HistoryPanel.tsx).

### De la transaction à la ligne affichée

1. Le portefeuille connecté fournit le numéro du dernier bloc et l’accès au RPC. Le code choisit une plage inclusive de 2 000 blocs au maximum. Avec un dernier bloc de 3 000, la plage va de 1 001 à 3 000.
2. `getLogs` demande les journaux émis par l’adresse de cet AMM. Les journaux d’autres contrats et ceux marqués comme retirés sont écartés. Un `Transfer` du jeton et un `Swap` de l’AMM peuvent provenir de la même transaction. Seul le second décrit ici l’action métier.
3. `amm.interface.parseLog` utilise l’ABI pour retrouver le nom de l’événement et ses arguments. Les champs indexés se trouvent dans les sujets du journal, les autres dans les données encodées. L’interface ethers les rassemble.
4. Le lecteur trie les lignes par bloc décroissant, puis par position du journal décroissante dans le bloc. Deux événements issus d’une même transaction peuvent partager le même hash. L’index permet de les distinguer.
5. Le composant filtre les résultats et en montre huit à la fois. Déplie une ligne pour voir l’adresse et le hash complet. Sur Sepolia, le hash ouvre l’explorateur.

| Événement | Personne concernée | Ce que tu peux vérifier |
| --- | --- | --- |
| `Swap` | Trader | Sens, entrée brute et sortie réelle |
| `LiquidityAdded` | Fournisseur | Actifs prélevés et parts créées |
| `LiquidityRemoved` | Fournisseur | Actifs rendus et parts brûlées |
| `NFTListed` | Vendeur | Numéro d’annonce, prix et monnaie |
| `NFTPurchased` | Acheteur et vendeur | Acheteur, vendeur et prix payé |
| `NFTListingCancelled` | Vendeur | Numéro de l’annonce annulée |

**Exercice.** Alice vend un NFT à Bob. Bob envoie la transaction. Alice coche **My wallet**. Pourquoi doit-elle retrouver cette vente ? Parce que le journal `NFTPurchased` contient son adresse dans le champ `seller`. Le filtre retient les deux parties et la ligne indique **NFT sold** pour Alice. Le menu de type conserve le nom de l’événement d’achat pour les deux comptes.

### Que signifie une liste vide ?

Le filtre peut exclure toutes les lignes. La période peut aussi être calme. Essaie **All events**, décoche **My wallet** puis consulte **Older blocks**. **Previous** et **Next** parcourent les résultats de la plage sélectionnée. **Older blocks** et **Newer blocks** changent la plage interrogée sur la chaîne. **Latest** recharge la période la plus récente.

Le périmètre couvre les événements de l’AMM. Une demande de jetons, une approbation ERC-20 et un paiement d’ETH ordinaire sont extérieurs à ce périmètre. Une transaction qui échoue ne laisse aucun événement métier confirmé. L’application ne tient aucune base de données personnelle.

### Que faire si le réseau ne répond plus ?

Le code compare le hash du dernier bloc de la plage avant et après lecture. S’il a changé, les résultats peuvent provenir de deux versions de la chaîne. La page est alors refusée. Ce contrôle ne garantit pas la finalité future. L’onglet ne sollicite le RPC que lorsqu’il est ouvert et ignore une réponse tardive après un changement de session.

Certains nœuds conservent peu de données anciennes. S’ils fournissent les événements mais refusent les anciennes réserves, tu gardes la liste sans courbe. S’ils refusent aussi les événements, le site signale que l’historique est indisponible. Reviens à **Latest**. Une indisponibilité de l’historique n’empêche pas d’utiliser les autres onglets.

<a id="c23"></a>
## 23. Bonus · Reconstruire et lire les trois graphiques

![Prix de la pool et historique des deux swaps sur Anvil](documentation/screenshots/history.png)

### Le problème de départ

Les événements décrivent les quantités échangées. Ils ne donnent pas directement les deux réserves de clôture de chaque bloc. Interroger les réserves deux fois pour chacun des 2 000 blocs serait coûteux en requêtes. Comment retrouver la série à partir d’un seul état final et des variations ?

Dans [history.ts](frontend/src/history.ts), `readHistory` demande les deux réserves au même numéro de bloc avec `blockTag`. La fonction `reconstruct` remonte ensuite les événements du plus récent au plus ancien. Chaque variation est écrite du point de vue de la pool.

| Action | Variation de A | Variation de B |
| --- | ---: | ---: |
| Vente de A contre B | + entrée complète | − sortie |
| Vente de B contre A | − sortie | + entrée complète |
| Dépôt | + A déposé | + B déposé |
| Retrait | − A retiré | − B retiré |
| Opération NFT | 0 | 0 |

Pour remonter dans le temps, utilise `réserve précédente = réserve suivante − variation`. C’est le montant d’entrée **brut** qui entre dans la réserve. Les frais restent dans la pool.

### TP sur papier · Deux opérations dans un bloc

Suppose une clôture à 109 A et 94 B. Le dernier échange du bloc a apporté 2 B et retiré 1 A. Juste avant, un autre échange a apporté 10 A et retiré 8 B. Les nombres sont simplifiés pour travailler la comptabilité.

1. Annule mentalement la dernière variation `(−1, +2)`. Tu retrouves 110 A et 92 B.
2. Annule ensuite la variation `(+10, −8)`. Tu retrouves 100 A et 100 B.
3. Le graphique conserve 109 A et 94 B à la clôture du bloc. L’état intermédiaire de 110 A et 92 B explique les mouvements, mais il n’est pas une clôture distincte.

Le [test de reconstruction](frontend/src/history.test.ts) reproduit ce raisonnement avec de vrais encodages ABI, des événements de vente, des dépôts, des retraits et des journaux à écarter.

### Lire correctement les séries

- **Spot price** montre la réserve de TKB divisée par la réserve de SF2 après conversion des décimales. L’unité affichée est le nombre de TKB par SF2. Ce prix marginal de la pool ne représente ni un cours en dollars ni le taux moyen d’un ordre important.
- **SF2 reserve** et **TKB reserve** montrent les réserves comptables. Un transfert direct non enregistré par l’AMM ne modifie aucune courbe.
- L’axe horizontal mesure des blocs. Le curseur permet de consulter un bloc intermédiaire. Les flèches du clavier déplacent la sélection. Entre deux changements, la dernière réserve connue demeure valable, ce qui explique le tracé en escalier.
- Une pool sans liquidité n’a pas de prix défini. La courbe de prix présente alors une interruption. Une période sans échange avec des réserves constantes produit au contraire une ligne horizontale.
- **Low** et **High** donnent les extrêmes des clôtures de la plage. La hauteur du dessin est normalisée. Compare les chiffres avant de juger l’importance du mouvement.

Le composant dessine une courbe SVG. Il calcule la hauteur relative avec les valeurs entières avant de convertir une petite coordonnée en pixels. Cela évite de convertir des milliers de milliards d’unités de jetons en nombres flottants. Les filtres du portefeuille agissent sur la liste uniquement. La pool est commune à tous.

### Démonstration à deux comptes

Sur Anvil, note les réserves, effectue un swap avec Alice, puis un second en sens inverse avec Bob. Ouvre **History** et inspecte les deux blocs. Coche **My wallet**. Une ligne doit disparaître si les deux comptes sont distincts, mais le graphique conserve les deux mouvements. Termine avec une vente NFT. L’historique doit changer sans variation des réserves attribuable à la vente.

**Question finale.** Pourquoi cette fonctionnalité a-t-elle pu être ajoutée sans redéployer sur Sepolia ? Le contrat publiait déjà les événements et exposait ses réserves. Cette évolution ajoute une manière de lire et de présenter ces données. Les règles d’exécution des transactions restent les mêmes.
