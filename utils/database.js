const {Sequelize} = require('sequelize');
//npg_5RTk2dfqFIla
const sequelize = new Sequelize('neondb', 'sanjeev.dasgupta', 'npg_YvtfdPk10WGm', {
    dialect: 'postgres',
    dialectOptions: {
    ssl: {
        rejectUnauthorized: false
    }
},
    host: 'ep-solitary-meadow-593229.ap-southeast-1.aws.neon.tech'
    
});

//export default sequelize;
module.exports = sequelize;

