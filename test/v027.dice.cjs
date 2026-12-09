const assert=require('node:assert/strict');
const {parseDice,rollDice}=require('../combat-log.js');
assert.deepEqual(parseDice('2d6 - 3'),{count:2,sides:6,modifier:-3,expression:'2d6-3'});
for(const expression of ['0d20','99d20','1d1','d20+10001','1d20x2'])assert.throws(()=>parseDice(expression));
const values=[4294967295,0,5];
const random={getRandomValues(out){out[0]=values.shift();return out;}};
assert.deepEqual(rollDice('2d6+3',random),{expression:'2d6+3',values:[1,6],total:10});
console.log('Dice notation, limits, modifier, and rejection sampling passed.');
