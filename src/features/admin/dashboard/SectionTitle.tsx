import styles from './SectionTitle.module.css';
export const SectionTitle = ({ children }: { children: React.ReactNode }) => <h2 className={styles.title}>{children}</h2>;
