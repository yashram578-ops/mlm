import Image from 'next/image';
import { firstName, greeting } from '@/lib/format.ts';
import house from './images/house.webp';
import styles from './Welcome.module.css';

export function Welcome({ name, at, note }: { name: string; at: string; note: string }) {
  return (
    <section className={styles.welcome}>
      <Image src={house} alt="The Almighty house with its door open and products on the purple road" sizes="600px" priority />
      <div>
        <p className={styles.hello}>{greeting(at)}, {firstName(name)}.</p>
        <p className={styles.text}>This is what waits for you today.</p>
        <span>{note}</span>
      </div>
    </section>
  );
}
