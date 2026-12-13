const http=require("http"),fs=require("fs");const LOG="weather_mock.log";
const scn=()=>{try{return JSON.parse(fs.readFileSync("weather_scn.json","utf8"))}catch(e){return {}}};
const pad=n=>String(n).padStart(2,"0");
const loc=d=>d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate())+"T"+pad(d.getHours())+":"+pad(d.getMinutes());
http.createServer((q,r)=>{const u=new URL(q.url,"http://x");const send=(c,o)=>{r.writeHead(c,{"Content-Type":"application/json"});r.end(JSON.stringify(o))};
 fs.appendFileSync(LOG,JSON.stringify({path:u.pathname,q:Object.fromEntries(u.searchParams),ua:q.headers["user-agent"]})+"\n");
 const S=scn();
 if(u.pathname==="/geo/search"){const n=u.searchParams.get("name");
  if(/juniper flats/i.test(n))return send(200,{results:[{name:"Juniper Flats",admin1:"New South Wales",country:"Australia",country_code:"AU",latitude:-33.1,longitude:151.1,timezone:"Australia/Sydney"},{name:"Juniper Flats",admin1:"California",country:"United States",country_code:"US",latitude:35.1234,longitude:-118.4567,timezone:"America/Los_Angeles"}]});
  if(/boston/i.test(n))return send(200,{results:[{name:"Boston",admin1:"Massachusetts",country:"United States",country_code:"US",latitude:42.36,longitude:-71.06,timezone:"America/New_York"}]});
  return send(200,{});}
 if(u.pathname==="/meteo/forecast"){const f=u.searchParams.get("temperature_unit")==="fahrenheit",T=c=>f?Math.round(c*9/5+32):c,now=new Date();now.setMinutes(0);
  const hrs=[...Array(13)].map((_,i)=>new Date(now.getTime()+i*3600e3));
  const pops=hrs.map((_,i)=>S.rainSoon&&i>=2&&i<=3?80:5);
  const day=[...Array(7)].map((_,i)=>{const d=new Date(now.getTime()+i*86400e3);return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate())});
  return send(200,{timezone:"America/Los_Angeles",current:{time:loc(now),temperature_2m:T(S.heat?39:22),apparent_temperature:T(S.heat?41:21),relative_humidity_2m:40,weather_code:2,wind_speed_10m:f?8:13,wind_gusts_10m:f?15:24,is_day:1},
   hourly:{time:hrs.map(loc),temperature_2m:hrs.map(()=>T(22)),precipitation_probability:pops,weather_code:hrs.map((_,i)=>pops[i]>50?63:1),wind_gusts_10m:hrs.map(()=>f?15:24)},
   daily:{time:day,weather_code:day.map(()=>2),temperature_2m_max:day.map((_,i)=>T(S.heat&&i===0?39:25)),temperature_2m_min:day.map(()=>T(11)),precipitation_probability_max:day.map((_,i)=>i===2?70:10),sunrise:day.map(d=>d+"T06:20"),sunset:day.map(d=>d+"T16:55"),uv_index_max:day.map(()=>5),wind_gusts_10m_max:day.map(()=>f?20:32)}});}
 if(u.pathname==="/nws/alerts/active")return send(200,{features:S.alert?[{properties:{id:"urn:alert:1",event:"Wind Advisory",severity:"Moderate",status:"Actual",headline:"Wind Advisory issued until 9 PM PST",ends:"2099-01-01T00:00:00Z"}}]:[]});
 if(u.pathname.startsWith("/google/")){
  if(u.searchParams.get("key")!=="GKEY")return send(403,{error:{message:"API key not valid. Please pass a valid API key."}});
  const im=u.searchParams.get("unitsSystem")==="IMPERIAL",T=c=>im?c*9/5+32:c,unit=im?"FAHRENHEIT":"CELSIUS";
  if(u.pathname.endsWith("currentConditions:lookup"))return send(200,{currentTime:new Date().toISOString(),timeZone:{id:"America/Los_Angeles"},isDaytime:true,weatherCondition:{description:{text:"Sunny"},type:"CLEAR"},temperature:{degrees:T(20),unit},feelsLikeTemperature:{degrees:T(19),unit},relativeHumidity:30,uvIndex:3,precipitation:{probability:{percent:0,type:"RAIN"}},wind:{speed:{value:im?10:16,unit:im?"MILES_PER_HOUR":"KILOMETERS_PER_HOUR"},gust:{value:im?20:32,unit:im?"MILES_PER_HOUR":"KILOMETERS_PER_HOUR"}}});
  if(u.pathname.endsWith("forecast/days:lookup")){const n=new Date();return send(200,{forecastDays:[...Array(7)].map((_,i)=>{const d=new Date(n.getTime()+i*86400e3);return{displayDate:{year:d.getFullYear(),month:d.getMonth()+1,day:d.getDate()},daytimeForecast:{weatherCondition:{description:{text:"Mostly sunny"}},precipitation:{probability:{percent:10}}},maxTemperature:{degrees:T(24),unit},minTemperature:{degrees:T(9),unit}}}),timeZone:{id:"America/Los_Angeles"}})}
  if(u.pathname.endsWith("forecast/hours:lookup"))return send(404,{error:{message:"not available in this test"}});
 }
 send(404,{error:"nope"});}).listen(4777);
