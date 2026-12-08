/**
 * The names of the secure storages the app knows about.
 *
 * ## Why the name of a storage is a contract
 *
 * The name of the Postman API key's storage was written twice: as a
 * literal in the screen that saves the key, and as a literal in the
 * screen that sends the collection to Postman. Two literals are two
 * truths, and the day one of them changes the two screens stop
 * talking to each other. The failure does not look like a typo: it
 * looks like "the key was never saved", and the person goes looking
 * for a key that is perfectly fine.
 *
 * So the name is written once, here, and everybody who needs it
 * imports it.
 *
 * It lives in the contracts because more than one module depends on
 * its **exact value**: the settings screen writes the key under this
 * name and the push screen reads it back. A name that only one module
 * used would be an implementation detail, not a contract.
 */

/**
 * The secure storage that holds the Postman API key.
 *
 * It is the name of the entry in the operating system's keychain,
 * and the key under which the browser build keeps the key in the
 * tab's memory.
 */
export const POSTMAN_SECURE_STORAGE_SERVICE = "postman-api-key";
