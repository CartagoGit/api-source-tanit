/**
 * Where the Postman bindings of a project live.
 *
 * Inside the project, and out of version control: a UID belongs to a
 * Postman account and a workspace, so the file another machine reads
 * would point at an environment that is not there.
 */
export const POSTMAN_BINDINGS_PATH = ".tanit/postman-bindings.json";
