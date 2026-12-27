// Показания датчиков выдуманы: одни и те же для панели и 3D-дома.
export const BASE={"Спальня":[21,46],"Гостиная":[23,42],"Кухня":[22,50],"Прихожая":[19,48],"Санузел":[24,62],"Котельная":[26,35],"Прачечная":[20,58]};
export const FLOOR={"Санузел":27,"Прихожая":24,"Кухня":25};
// суточные ряды: час 0..23
export const series=(room,kind)=>[...Array(24).keys()].map(h=>{
  const [t,hum]=BASE[room],k=room.length;
  if(kind==="temp")return +(t+Math.sin((h-9+k%3)/24*6.283)*1.3).toFixed(1);
  if(kind==="floor")return +(FLOOR[room]+(h>=5&&h<=8||h>=18&&h<=22?1.8:0)+Math.sin(h/4+k)*.3).toFixed(1);
  return Math.round(hum+Math.sin(h/3+k)*3+(room==="Санузел"&&(h===7||h===21)?18:0));
});
export const now=(r,k)=>series(r,k)[new Date().getHours()];
