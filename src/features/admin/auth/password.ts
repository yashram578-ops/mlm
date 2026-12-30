/** The same rules on the first login and in "My password". The server checks them again, and also refuses easy passwords. */
export const PASSWORD_HELP = 'Use at least 10 letters or numbers.', PASSWORD_SAVED = 'Your new password is saved.';
export const newPasswordProblem = (password: string, again: string) =>
  password.length < 10 ? PASSWORD_HELP : password !== again ? 'The two passwords are not the same.' : undefined;
