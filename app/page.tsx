import {redirect} from 'next/navigation';
import {actor} from '../lib/auth';

export default async function Home(){
 const user=await actor();
 redirect(user?'/da-khoa':'/connect/index.html');
}
