cd "$(dirname "$0")"
node mock3.js &
MP=$!
sleep 0.7
ATLAS_TEST_ALLOW_PRIVATE=1 ATLAS_DDG_URL=http://127.0.0.1:4555/html/ node -e '
const w=require("./atlas-control-center/web.js").create({});
w.findRestaurant("Panera Bread","Juniper Flats, CA").then(r=>console.log(JSON.stringify(r,null,1))).catch(e=>console.log("ERR",e.message));
'
kill $MP
