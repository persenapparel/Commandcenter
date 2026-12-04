'use strict';
// RETIRED: the register UI owner now provides pos/showroom-navigation.js.
// The older backend integration transform was tested against the 8-commit UI
// branch, but conflicts with the newer navigation module and checkout owner
// integration. Never apply both transforms. See the current backend handoff.
function prepare(){throw Error('Superseded navigation candidate. Use the register UI owner lifecycle and coordinate the checkout integration; see current backend handoff.');}
module.exports={prepare};
if(require.main===module){try{prepare()}catch(e){console.error(e.message);process.exitCode=1}}
