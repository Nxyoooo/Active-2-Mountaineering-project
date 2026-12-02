/* Matterwatch Watch – Konfiguration
 * relayUrl: Adresse deines Relay-Dienstes (siehe relay/README.md), ohne Schrägstrich am Ende.
 * Muss mit der Adresse übereinstimmen, die du in der Handy-App unter „Uhr“ einträgst. */
var HF_CONFIG = {
  relayUrl: 'https://matterwatch-relay.cosmichub123123.workers.dev',
  tileUrl: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
  tileSubdomains: ['a', 'b', 'c'],
  tileConcurrency: 2
};
