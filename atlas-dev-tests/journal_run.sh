cd "$(dirname "$0")"
node journal_test.js; R1=$?
node journal_srv_test.js; R2=$?
echo "exit codes: unit=$R1 server=$R2"
[ $R1 -eq 0 ] && [ $R2 -eq 0 ]
