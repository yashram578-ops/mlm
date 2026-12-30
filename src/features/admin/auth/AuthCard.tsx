import Image, { type StaticImageData } from 'next/image';
import logo from '@/images/logo.png';
import styles from './AuthCard.module.css';

type Props = { title: string; text: string; tall: StaticImageData; wide: StaticImageData; alt: string; onSubmit: () => void; children: React.ReactNode };

/** The card of the login pages: a picture on the left (on a phone: on top) and the form beside it. */
export function AuthCard({ title, text, tall, wide, alt, onSubmit, children }: Props) {
  return (
    <main className={styles.page}>
      <div className={styles.card}>
        <div className={styles.picture}>
          <Image className={styles.logo} src={logo} alt="Almighty" sizes="156px" priority />
          <Image className={`${styles.image} ${styles.tall}`} src={tall} alt={alt} sizes="620px" priority />
          <Image className={`${styles.image} ${styles.wide}`} src={wide} alt={alt} sizes="640px" />
        </div>
        <form className={styles.form} noValidate onSubmit={e => { e.preventDefault(); onSubmit(); }}>
          <h1>{title}</h1>
          <p className={styles.text}>{text}</p>
          {children}
        </form>
      </div>
    </main>
  );
}
